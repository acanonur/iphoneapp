import { describe, expect, it } from 'vitest';
import {
  MOVE_GROUPS,
  countMovable,
  recordsToMove,
  recordsToResend,
  recordsToShare,
  type MovableEntities,
} from '../src/transfer.js';

const NOW = Date.UTC(2026, 11, 21, 12);
const HOUR = 3600_000;
const identity = { from: { userId: 'me-local' }, to: { userId: 'member-1', name: 'Deniz' } };

type Row = Record<string, unknown> & { id: string };

function table(rows: Row[]): Record<string, Row & { deleted: boolean }> {
  return Object.fromEntries(rows.map((row) => [row.id, { deleted: false, createdBy: 'me-local', ...row }]));
}

const entities: MovableEntities = {
  events: table([
    { id: 'trip', title: 'Fly to İzmir', startsAt: NOW + HOUR, endsAt: NOW + 2 * HOUR },
    { id: 'now', title: 'Running right now', startsAt: NOW - HOUR, endsAt: NOW + HOUR },
    { id: 'past', title: 'Dentist', startsAt: NOW - 3 * HOUR, endsAt: NOW - 2 * HOUR },
    { id: 'cancelled', title: 'Cancelled', startsAt: NOW + HOUR, endsAt: NOW + 2 * HOUR, deleted: true },
  ]),
  tasks: table([
    { id: 'open', title: 'Book the hotel', done: false, assigneeId: 'me-local', doneBy: null },
    { id: 'finished', title: 'A private thing I did', done: true, assigneeId: null, doneBy: 'me-local' },
  ]),
  shoppingItems: table([
    { id: 'milk', name: 'Milk', runId: null, checkedBy: 'me-local' },
    { id: 'old-milk', name: 'Milk', runId: 'run-1', checkedBy: 'me-local' },
  ]),
  chores: table([
    { id: 'bins', title: 'Bins', assigneeId: 'me-local', history: [{ by: 'me-local', at: 1 }] },
  ]),
  notes: table([
    { id: 'packing', title: 'Packing', linkedEventId: 'trip' },
    { id: 'teeth', title: 'Ask the dentist', linkedEventId: 'past' },
  ]),
  links: table([{ id: 'hotel', url: 'https://example.com' }]),
  trips: table([{ id: 'izmir', name: 'İzmir' }]),
  tripMembers: table([
    { id: 'tm-me', tripId: 'izmir', name: 'Me', userId: 'me-local' },
    { id: 'tm-friend', tripId: 'izmir', name: 'Ada', userId: null },
  ]),
  expenses: table([{ id: 'dinner', tripId: 'izmir', paidBy: 'tm-me', splits: [{ memberId: 'tm-friend' }] }]),
  settlements: table([]),
  busyBlocks: table([{ id: 'busy', ownerId: 'me-local' }]),
};

describe('countMovable', () => {
  it('counts only what is still ahead', () => {
    expect(countMovable(entities, NOW)).toEqual({
      plans: 2,
      todos: 1,
      shopping: 1,
      chores: 1,
      notes: 2,
      links: 1,
      ledgers: 1,
    });
  });

  it('counts nothing in an empty project', () => {
    expect(Object.values(countMovable({}, NOW)).every((n) => n === 0)).toBe(true);
  });
});

describe('recordsToMove', () => {
  it('moves exactly what was counted', () => {
    const counts = countMovable(entities, NOW);
    const first = { plans: 'events', todos: 'tasks', shopping: 'shoppingItems', chores: 'chores', notes: 'notes', links: 'links', ledgers: 'trips' } as const;
    for (const group of MOVE_GROUPS) {
      const moved = recordsToMove(entities, [group], identity, NOW);
      expect(moved[first[group]]).toHaveLength(counts[group]);
    }
  });

  it('leaves history and private leftovers behind', () => {
    const moved = recordsToMove(entities, ['plans', 'todos', 'shopping'], identity, NOW);
    const everything = JSON.stringify(moved);
    expect(everything).not.toContain('A private thing I did');
    expect(everything).not.toContain('Dentist');
    expect(everything).not.toContain('old-milk');
  });

  it('takes only the groups that were chosen', () => {
    expect(Object.keys(recordsToMove(entities, ['links'], identity, NOW))).toEqual(['links']);
    expect(recordsToMove(entities, [], identity, NOW)).toEqual({});
  });

  it('never takes along the times read from a calendar', () => {
    expect(recordsToMove(entities, MOVE_GROUPS, identity, NOW).busyBlocks).toBeUndefined();
  });

  it('points everything at the person’s new membership', () => {
    const moved = recordsToMove(entities, MOVE_GROUPS, identity, NOW);

    expect(moved.tasks![0]!.assigneeId).toBe('member-1');
    expect(moved.shoppingItems![0]!.checkedBy).toBe('member-1');
    expect(moved.chores![0]!.assigneeId).toBe('member-1');
    expect(moved.chores![0]!.history).toEqual([{ by: 'member-1', at: 1 }]);
    for (const rows of Object.values(moved)) {
      for (const row of rows!) expect(row.createdBy).toBe('member-1');
    }
    expect(JSON.stringify(moved)).not.toContain('me-local');
  });

  it('keeps ids, so an expense still knows its ledger and who paid', () => {
    const moved = recordsToMove(entities, ['ledgers'], identity, NOW);
    expect(moved.trips![0]!.id).toBe('izmir');
    expect(moved.expenses![0]).toMatchObject({ tripId: 'izmir', paidBy: 'tm-me' });
    expect(moved.tripMembers).toMatchObject([
      { id: 'tm-me', name: 'Deniz', userId: 'member-1' },
      { id: 'tm-friend', name: 'Ada', userId: null },
    ]);
  });

  it('leaves the name in a ledger to somebody who has not said what they are called', () => {
    const nameless = { ...identity, to: { userId: 'member-1', name: '' } };
    const moved = recordsToMove(entities, ['ledgers'], nameless, NOW);
    expect(moved.tripMembers![0]).toMatchObject({ id: 'tm-me', name: 'Me', userId: 'member-1' });
  });

  it('detaches a note from a plan that is not coming along', () => {
    const both = recordsToMove(entities, ['plans', 'notes'], identity, NOW);
    expect(both.notes!.map((n) => [n.id, n.linkedEventId])).toEqual([
      ['packing', 'trip'],
      ['teeth', null],
    ]);
    const notesOnly = recordsToMove(entities, ['notes'], identity, NOW);
    expect(notesOnly.notes!.every((n) => n.linkedEventId === null)).toBe(true);
  });

  it('does not change the originals', () => {
    const before = JSON.stringify(entities);
    recordsToMove(entities, MOVE_GROUPS, identity, NOW);
    expect(JSON.stringify(entities)).toBe(before);
  });
});

describe('sharing a whole project', () => {
  it('takes everything along, except for when somebody is busy', () => {
    const shared = recordsToShare(entities, identity);
    expect(shared.tasks?.map((row) => row.id)).toEqual(['open', 'finished']);
    expect(shared.events?.map((row) => row.id)).toEqual(['trip', 'now', 'past']);
    expect(shared).not.toHaveProperty('busyBlocks');
    for (const rows of Object.values(shared)) for (const row of rows) expect(row.createdBy).toBe('member-1');
  });

  it('cuts what is longer than the others can receive', () => {
    const [note] = recordsToShare({ ...entities, notes: table([{ id: 'n', title: 'x'.repeat(600) }]) }, identity).notes!;
    expect(note).toMatchObject({ title: 'x'.repeat(500) });
  });
});

describe('sending again what never arrived', () => {
  it('keeps a note at a plan that is there already', () => {
    const notes = table([{ id: 'n', title: 'Packing', linkedEventId: 'there already' }]);
    expect(recordsToShare({ notes }, identity).notes![0]).toMatchObject({ linkedEventId: null });
    expect(recordsToResend({ notes }, identity).notes![0]).toMatchObject({ linkedEventId: 'there already' });
  });
});
