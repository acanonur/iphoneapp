import { describe, expect, it } from 'vitest';
import { openDatabase, Store } from '../src/db.js';
import { SyncEngine } from '../src/sync.js';

/**
 * A phone that has been away for a while catches up in several pulls. What it
 * ends up with must not depend on how the rows were cut into pages.
 */
describe('catching up in pages', () => {
  function setUp(maxPullRows: number) {
    const db = openDatabase(':memory:');
    const store = new Store(db);
    const space = store.createSpace('Home');
    const { user } = store.addMember(space.id, 'Ada');
    return { sync: new SyncEngine(db, { maxPullRows }), spaceId: space.id, userId: user.id };
  }

  const row = (id: string, title = id) => ({ id, updatedAt: 1, deleted: false, title });

  function catchUp(sync: SyncEngine, spaceId: string): { ids: string[]; pulls: number } {
    const seen = new Set<string>();
    let since = 0;
    for (let pulls = 1; pulls < 200; pulls++) {
      const page = sync.pull(spaceId, since);
      for (const rows of Object.values(page.changes)) for (const r of rows!) seen.add(String(r.id));
      since = page.rev;
      if (!page.more) return { ids: [...seen].sort(), pulls };
    }
    throw new Error('never finished');
  }

  it.each([1, 2, 3, 5, 7, 100])('finds every kind of record, %i rows at a time', (maxPullRows) => {
    const { sync, spaceId, userId } = setUp(maxPullRows);
    const expected: string[] = [];
    // Mixed kinds in every revision, and one revision far bigger than a page.
    for (let i = 0; i < 6; i++) {
      const many = i === 3 ? 12 : 2;
      const ids = (kind: string) => Array.from({ length: many }, (_, n) => `${kind}-${i}-${n}`);
      sync.push(spaceId, userId, {
        notes: ids('note').map((id) => row(id)),
        tasks: ids('task').map((id) => row(id)),
        links: i % 2 ? ids('link').map((id) => ({ id, updatedAt: 1, deleted: false, url: 'https://example.com' })) : [],
      });
      expected.push(...ids('note'), ...ids('task'), ...(i % 2 ? ids('link') : []));
    }
    expect(catchUp(sync, spaceId).ids).toEqual(expected.sort());
  });

  it('puts less into one answer when it is a lot of text', () => {
    const { sync, spaceId, userId } = setUp(10);
    const notes = ['a', 'b', 'c', 'd', 'e'];
    for (const id of notes) sync.push(spaceId, userId, { notes: [{ ...row(id), body: 'x'.repeat(4000) }] });
    expect(sync.pull(spaceId, 0).changes.notes?.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(catchUp(sync, spaceId)).toEqual({ ids: notes, pulls: 3 });
  });

  it('needs only one pull when everything fits', () => {
    const { sync, spaceId, userId } = setUp(100);
    sync.push(spaceId, userId, { notes: [row('a')], tasks: [row('b')] });
    expect(catchUp(sync, spaceId)).toEqual({ ids: ['a', 'b'], pulls: 1 });
  });
});
