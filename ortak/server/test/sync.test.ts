/**
 * Paging behaviour of the delta-sync pull.
 *
 * The cursor a client sends back must always sit on a complete revision, and
 * every pull must move it forward — otherwise a client can get stuck asking for
 * the same data forever.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/database.js';
import { openDatabase, Store } from '../src/db.js';
import { SyncEngine } from '../src/sync.js';
import type { EntityKind } from '../../shared/src/types.js';

let db: Db;
let spaceId: string;
let userId: string;

beforeEach(() => {
  db = openDatabase(':memory:');
  const store = new Store(db);
  const space = store.createSpace('Ev');
  spaceId = space.id;
  userId = store.addMember(spaceId, 'Ada').user.id;
});

function note(id: string, title: string) {
  return { id, updatedAt: 1, deleted: false, title, body: '', tags: [], pinned: false, exportedAt: null };
}

function message(id: string, body: string) {
  return {
    id,
    updatedAt: 1,
    deleted: false,
    chatName: 'Ev',
    author: 'Ada',
    sentAt: 1,
    body,
    kind: 'message',
    mediaName: null,
    source: 'whatsapp-export',
    importId: 'imp1',
    starred: false,
    tags: [],
  };
}

/**
 * Pull repeatedly until the server reports nothing new.
 *
 * Counts *distinct* ids per kind, and everything that was sent in `delivered`.
 * What must hold is that every row arrives and the loop terminates.
 */
function drain(
  sync: SyncEngine,
  kinds?: EntityKind[],
): { rows: Record<string, number>; pulls: number; delivered: number } {
  const seen: Record<string, Set<string>> = {};
  let cursor = 0;
  let pulls = 0;
  let delivered = 0;

  for (;;) {
    const result = sync.pull(spaceId, cursor, kinds);
    pulls++;

    for (const [kind, list] of Object.entries(result.changes)) {
      seen[kind] ??= new Set();
      for (const row of list ?? []) {
        seen[kind]!.add(String((row as { id: string }).id));
        delivered++;
      }
    }

    if (result.rev === cursor) break;
    cursor = result.rev;

    // A stuck cursor would otherwise spin here forever.
    if (pulls > 50) throw new Error('pull never converged');
  }

  const rows = Object.fromEntries(Object.entries(seen).map(([k, set]) => [k, set.size]));
  return { rows, pulls, delivered };
}

describe('pull paging', () => {
  it('delivers everything in one go when it fits', () => {
    const sync = new SyncEngine(db, { maxPullRows: 100 });
    sync.push(spaceId, userId, { notes: [note('n1', 'One'), note('n2', 'Two')] });

    const result = sync.pull(spaceId, 0);
    expect(result.changes.notes).toHaveLength(2);
  });

  it('stops on a revision boundary rather than mid-revision', () => {
    const sync = new SyncEngine(db, { maxPullRows: 3 });
    // Four revisions of two notes each.
    for (let rev = 0; rev < 4; rev++) {
      sync.push(spaceId, userId, {
        notes: [note(`n${rev}a`, `${rev}a`), note(`n${rev}b`, `${rev}b`)],
      });
    }

    const first = sync.pull(spaceId, 0, ['notes']);
    // Budget 3 cannot fit revisions 1 and 2 (four rows), so it must stop after
    // revision 1 with two rows rather than send three and claim two revisions.
    expect(first.changes.notes).toHaveLength(2);
    expect(first.rev).toBe(1);

    const { rows, pulls } = drain(sync, ['notes']);
    expect(rows.notes).toBe(8);
    expect(pulls).toBeGreaterThan(1);
  });

  it('sends an oversized revision whole instead of stalling', () => {
    // This is the WhatsApp-import shape: every message written at one revision.
    const sync = new SyncEngine(db, { maxPullRows: 5 });
    const bulk = Array.from({ length: 20 }, (_, i) => message(`m${i}`, `message ${i}`));
    sync.writeRows(spaceId, userId, 'archiveMessages', bulk);

    const result = sync.pull(spaceId, 0, ['archiveMessages']);
    // Over budget on purpose — the alternative is a cursor that never moves.
    expect(result.changes.archiveMessages).toHaveLength(20);
    expect(result.rev).toBe(1);

    // And the next pull is genuinely empty.
    const next = sync.pull(spaceId, result.rev, ['archiveMessages']);
    expect(next.changes.archiveMessages ?? []).toHaveLength(0);
    expect(next.rev).toBe(result.rev);
  });

  it('always converges, whatever the mix of revision sizes', () => {
    const sync = new SyncEngine(db, { maxPullRows: 4 });

    sync.writeRows(spaceId, userId, 'archiveMessages', [message('big1', 'x'), message('big2', 'y')]);
    sync.push(spaceId, userId, { notes: [note('n1', 'One')] });
    sync.writeRows(
      spaceId,
      userId,
      'archiveMessages',
      Array.from({ length: 9 }, (_, i) => message(`bulk${i}`, `b${i}`)),
    );
    sync.push(spaceId, userId, { notes: [note('n2', 'Two'), note('n3', 'Three')] });

    const { rows } = drain(sync);
    expect(rows.notes).toBe(3);
    expect(rows.archiveMessages).toBe(11);
  });

  it('never lets the cursor run ahead of what was delivered', () => {
    const sync = new SyncEngine(db, { maxPullRows: 2 });
    for (let rev = 0; rev < 5; rev++) {
      sync.push(spaceId, userId, { notes: [note(`n${rev}`, `note ${rev}`)] });
    }

    // Walk the cursor forward one pull at a time and check that no revision is
    // skipped: everything the server ever sends must be seen exactly once.
    const seen = new Set<string>();
    let cursor = 0;
    for (let i = 0; i < 20; i++) {
      const result = sync.pull(spaceId, cursor, ['notes']);
      for (const row of result.changes.notes ?? []) {
        seen.add(String((row as { id: string }).id));
      }
      if (result.rev === cursor) break;
      cursor = result.rev;
    }

    expect(seen.size).toBe(5);
  });

  it('does not send the same over and over because there are many kinds', () => {
    const sync = new SyncEngine(db, { maxPullRows: 50 });
    // A household that adds a few things of every sort each day.
    const row = (id: string, fields: object) => ({ id, updatedAt: 1, deleted: false, ...fields });
    for (let day = 0; day < 100; day++) {
      const busy = [0, 1, 2, 3].map((i) => row(`b${day}-${i}`, { ownerId: userId, startsAt: 1, endsAt: 2 }));
      sync.push(spaceId, userId, { busyBlocks: busy, events: [row(`e${day}`, { title: 'x', startsAt: 1, endsAt: 2 })] });
      sync.push(spaceId, userId, { shoppingItems: [row(`s${day}`, { name: 'x' })] });
      sync.push(spaceId, userId, { tasks: [row(`t${day}`, { title: 'x' })] });
      sync.push(spaceId, userId, { notes: [note(`n${day}`, 'x')] });
    }

    const { rows, pulls, delivered } = drain(sync);
    expect(rows).toEqual({ busyBlocks: 400, events: 100, shoppingItems: 100, tasks: 100, notes: 100 });
    expect(delivered).toBe(800);
    expect(pulls).toBeLessThan(20);
  });

  it('restricts a pull to the kinds asked for', () => {
    const sync = new SyncEngine(db, { maxPullRows: 100 });
    sync.push(spaceId, userId, { notes: [note('n1', 'One')] });
    sync.writeRows(spaceId, userId, 'archiveMessages', [message('m1', 'hello')]);

    const result = sync.pull(spaceId, 0, ['notes']);
    expect(result.changes.notes).toHaveLength(1);
    expect(result.changes.archiveMessages).toBeUndefined();
  });
});

describe('a database put back from a backup', () => {
  const write = (sync: SyncEngine, id: string) => sync.push(spaceId, userId, { notes: [note(id, id)] });

  it('is noticed by every phone that has seen more, as soon as one of them gives it away', () => {
    const before = new SyncEngine(db);
    for (const id of ['a', 'b', 'c']) write(before, id);
    const backupRev = before.currentRev(spaceId);
    const told = { rev: backupRev, more: true, changes: {}, backupRev };

    // Started again with what the backup had. Somebody who knows no more writes first.
    const sync = new SyncEngine(db);
    write(sync, 'd');
    write(sync, 'e');
    expect(sync.pull(spaceId, backupRev + 1)).not.toHaveProperty('backupRev');
    expect(sync.pull(spaceId, backupRev + 10)).toMatchObject(told);

    for (const engine of [sync, new SyncEngine(db, { maxPullRows: 2 })]) {
      for (const ahead of [1, 2, 10, 11, 300]) expect(engine.pull(spaceId, backupRev + ahead)).toMatchObject(told);
      // Whoever starts over gets everything without being told again.
      expect(drain(engine).rows).toEqual({ notes: 5 });
      expect(engine.pull(spaceId, engine.currentRev(spaceId))).toMatchObject({ more: false, changes: {} });
    }
    expect(sync.pull(spaceId, backupRev).changes.notes?.map(({ id }) => id)).toEqual(['d', 'e']);
    write(sync, 'f');
    expect(drain(sync).rows).toEqual({ notes: 6 });
  });

  it('takes no nonsense for a sign of it', () => {
    const sync = new SyncEngine(db);
    write(sync, 'a');
    for (const since of [1e300, Number.MAX_SAFE_INTEGER]) sync.pull(spaceId, since);
    expect(sync.currentRev(spaceId)).toBe(1);
  });
});
