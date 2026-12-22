import { describe, expect, it } from 'vitest';
import {
  documentFor,
  foldWithOffsets,
  indexDocument,
  searchIndexed,
  searchProjects,
  searchWords,
  snippetFor,
  type IndexedDocument,
  type SearchableProject,
  type SearchDocument,
} from '../src/search.js';

function doc(partial: Partial<SearchDocument> & { entityId: string }): IndexedDocument {
  return indexDocument({
    kind: 'notes',
    title: '',
    body: '',
    context: '',
    sortAt: 0,
    ...partial,
  });
}

const ids = (result: { hits: { entityId: string }[] }) => result.hits.map((hit) => hit.entityId);

describe('searchWords', () => {
  it('drops accents, and maps the letters that are not accents', () => {
    expect(searchWords('Alışveriş Listesi')).toEqual(['alisveris', 'listesi']);
    expect(searchWords('İSTANBUL')).toEqual(['istanbul']);
    expect(searchWords('Straße 12, Köln')).toEqual(['strasse', '12', 'koln']);
  });

  it('splits on anything that is not a letter or a digit', () => {
    expect(searchWords('ev/tamirat — musluk(2)')).toEqual(['ev', 'tamirat', 'musluk', '2']);
    expect(searchWords('🛒 …!')).toEqual([]);
    expect(searchWords('')).toEqual([]);
  });

  it('reads an accent typed as a separate mark the same as a built-in one', () => {
    expect(searchWords('cafe\u0301')).toEqual(searchWords('café'));
  });
});

describe('searchIndexed', () => {
  const documents = [
    doc({ entityId: 'plumber', title: 'Tesisatçı', body: 'Perşembe sabahı geliyor', sortAt: 3 }),
    doc({ entityId: 'mention', title: 'Randevular', body: 'tesisatçı, elektrikçi', sortAt: 5 }),
    doc({ entityId: 'street', title: 'Adres', body: 'Müllerstraße 12', sortAt: 1 }),
    doc({ entityId: 'task', kind: 'tasks', title: 'Call the plumber', context: 'Home', sortAt: 9 }),
  ];

  it('finds words typed without their Turkish or German letters', () => {
    expect(ids(searchIndexed(documents, 'tesisatci')).sort()).toEqual(['mention', 'plumber']);
    expect(ids(searchIndexed(documents, 'mullerstrasse'))).toEqual(['street']);
  });

  it('ranks a match in the title above one in the body', () => {
    expect(ids(searchIndexed(documents, 'tesisatci'))[0]).toBe('plumber');
  });

  it('treats every bare word as the start of a word, and needs all of them', () => {
    expect(ids(searchIndexed(documents, 'plumb'))).toEqual(['task']);
    expect(ids(searchIndexed(documents, 'call plumb'))).toEqual(['task']);
    expect(ids(searchIndexed(documents, 'call elektrik'))).toEqual([]);
    // A word is not found from its middle.
    expect(ids(searchIndexed(documents, 'lumber'))).toEqual([]);
  });

  it('matches a quoted phrase only where the words stand together', () => {
    expect(ids(searchIndexed(documents, '"the plumber"'))).toEqual(['task']);
    expect(ids(searchIndexed(documents, '"plumber the"'))).toEqual([]);
    // Quoted means exact, so an unfinished word no longer counts.
    expect(ids(searchIndexed(documents, '"the plumb"'))).toEqual([]);
  });

  it('is not upset by punctuation', () => {
    expect(ids(searchIndexed(documents, '*(call:'))).toEqual(['task']);
    expect(searchIndexed(documents, '" ( ) *').total).toBe(0);
    expect(searchIndexed(documents, '   ').total).toBe(0);
  });

  it('can be narrowed to kinds and to a span of time', () => {
    expect(ids(searchIndexed(documents, 'plumber', { kinds: ['notes'] }))).toEqual([]);
    expect(ids(searchIndexed(documents, 'tesisatci', { from: 4 }))).toEqual(['mention']);
    expect(ids(searchIndexed(documents, 'tesisatci', { to: 4 }))).toEqual(['plumber']);
  });

  it('counts everything while returning a page at a time', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      doc({ entityId: `n${i}`, title: 'milk', sortAt: i }),
    );
    const page = searchIndexed(many, 'milk', { limit: 5, offset: 5, order: 'recent' });
    expect(page.total).toBe(12);
    expect(ids(page)).toEqual(['n6', 'n5', 'n4', 'n3', 'n2']);
  });

  it('returns text as it was written, not as it was folded', () => {
    const [hit] = searchIndexed(documents, 'persembe').hits;
    expect(hit!.title).toBe('Tesisatçı');
    expect(hit!.snippet).toContain('Perşembe');
  });
});

describe('snippetFor', () => {
  it('keeps offsets right when folding changes the length', () => {
    const { folded, offsets } = foldWithOffsets('Straße');
    expect(folded).toBe('strasse');
    expect(offsets[4]).toBe(4);
    expect(offsets[5]).toBe(4);
  });

  it('finds the place in a long text when it was typed without the accents', () => {
    const text = `${'a '.repeat(200)}Perşembe günü Über-Übergabe${' b'.repeat(200)}`;
    for (const typed of ['persembe', 'gunu', 'uber']) {
      expect(snippetFor(text, [typed])).toContain('Perşembe günü Über-Übergabe');
    }
  });

  it('cuts a window around the match in a long text', () => {
    const text = `${'a '.repeat(200)}Musluk damlıyor${' b'.repeat(200)}`;
    const snippet = snippetFor(text, ['musluk']);
    expect(snippet).toContain('Musluk damlıyor');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet.length).toBeLessThan(200);
  });
});

describe('documentFor', () => {
  it('makes every level of a tag findable', () => {
    const document = documentFor('notes', { title: 'Boiler', body: '#ev/tamirat', tags: [], updatedAt: 1 })!;
    const indexed = indexDocument({ ...document, entityId: 'n' });
    expect(searchIndexed([indexed], 'ev').total).toBe(1);
    expect(searchIndexed([indexed], 'tamirat').total).toBe(1);
  });

  it('leaves out records nobody would search for', () => {
    expect(documentFor('settlements', {})).toBeNull();
    expect(documentFor('tripMembers', {})).toBeNull();
    expect(documentFor('busyBlocks', {})).toBeNull();
  });
});

describe('searchProjects', () => {
  const row = (id: string, fields: Record<string, unknown>) => ({ ...fields, id, deleted: false, updatedAt: 1 });

  it('finds things in every project and says which one they are in', () => {
    const projects: SearchableProject[] = [
      { id: 'mine', entities: { notes: { n1: row('n1', { title: 'Tesisatçı', body: 'Ahmet usta' }) } } },
      {
        id: 'home',
        entities: {
          tasks: { t1: row('t1', { title: 'Tesisatçıyı ara' }) },
          notes: { n2: row('n2', { title: 'Boiler' }), n3: { ...row('n3', { title: 'tesisat' }), deleted: true } },
        },
      },
    ];
    const { total, hits } = searchProjects(projects, 'tesisatci');
    expect(total).toBe(2);
    expect(hits.map((hit) => [hit.projectId, hit.entityId]).sort()).toEqual([
      ['home', 't1'],
      ['mine', 'n1'],
    ]);
    expect(searchProjects(projects, 'tesisatci', { kinds: ['tasks'] }).total).toBe(1);
  });

  it('notices an edit', () => {
    const written = (title: string) => [{ id: 'mine', entities: { notes: { n1: row('n1', { title }) } } }];
    expect(searchProjects(written('Plumber'), 'plumber').total).toBe(1);
    expect(searchProjects(written('Electrician'), 'plumber').total).toBe(0);
  });

  it('has whole days on the same date as whoever wrote them down', () => {
    // Midnight in Istanbul, wherever this runs.
    const startsAt = Date.UTC(2026, 11, 23, 21);
    const [birthday, bins] = searchProjects(
      [
        {
          id: 'home',
          entities: {
            events: { e1: row('e1', { title: 'Party', startsAt, endsAt: startsAt + 86_400_000, allDay: true }) },
            chores: { c1: row('c1', { title: 'Party cleaning', nextDueAt: startsAt }) },
          },
        },
      ],
      'party',
    ).hits;
    expect(birthday!.sortAt).toBe(new Date(2026, 11, 24).getTime());
    expect(bins!.sortAt).toBe(new Date(2026, 11, 24).getTime());
  });
});
