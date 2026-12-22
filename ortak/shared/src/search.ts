/**
 * Searching everything at once: folding, excerpts, and the search itself.
 *
 * The phone holds every plan, note, to-do and link it can show, so it can also
 * search them without asking anyone — which matters most for a project that
 * only exists on that phone. A server that keeps a full-text index uses the
 * same folding and the same description of each record, so the two give the same
 * answers to the same words.
 *
 * ## Why the text is folded by hand
 *
 * Dropping accents turns ş→s, ğ→g, ö→o, ü→u and ç→c, which covers most Turkish
 * and all German. It does *not* turn the Turkish dotless ı into i, because that
 * is a distinct letter rather than an accented one. The practical effect is
 * that "alisveris" typed on a keyboard set to English would never find
 * "Alışveriş listesi". ß→ss is folded for the same reason: "strasse" should
 * find "Straße".
 */

import { planHere } from './calendarWork.js';
import { deviceOffset, sameDate } from './localTime.js';
import { expandedTags } from './tags.js';
import type { EntityKind, EventItem } from './types.js';

/** Characters that dropping accents does not reach. */
const FOLD_MAP: Record<string, string> = {
  ı: 'i',
  İ: 'i',
  ß: 'ss',
  ẞ: 'ss',
};

export function foldSearchText(input: string): string {
  return foldWithOffsets(input).folded;
}

/**
 * Fold, and record where each folded character came from.
 *
 * `offsets[i]` is the index in `input` that produced folded character `i`, so a
 * match found in the folded text can be sliced out of the original. The mapping
 * is not the identity: 'ß' folds to two characters, and astral characters such
 * as an emoji occupy two UTF-16 units in the source.
 */
export function foldWithOffsets(input: string): { folded: string; offsets: number[] } {
  let folded = '';
  const offsets: number[] = [];
  let index = 0;

  for (const ch of input) {
    // Lowercasing per character, after the map, avoids JS turning 'İ' into
    // 'i' + U+0307 and keeps the offsets aligned.
    const lower = (FOLD_MAP[ch] ?? ch).toLowerCase();
    // Plain letters have no accent to lose, and this runs over whole chats.
    const mapped =
      ch < '\u0080' ? lower : lower.normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC');
    for (let i = 0; i < mapped.length; i++) offsets.push(index);
    folded += mapped;
    index += ch.length;
  }

  return { folded, offsets };
}

/** Bare words from whatever the user typed, folded, longest first. */
export function queryTerms(raw: string): string[] {
  return [...new Set(raw.match(/[^\s"*()]+/gu) ?? [])]
    .map((term) => foldSearchText(term))
    .filter((term) => term.length > 0)
    .sort((a, b) => b.length - a.length);
}

const SNIPPET_RADIUS = 90;

/**
 * A readable excerpt of `display`, centred on the first query term that occurs
 * in it.
 *
 * Locating the match in a folded copy and slicing the *original* gives an
 * excerpt with the writing intact, where excerpting the folded text would read
 * back lowercased and stripped of its Turkish and German characters.
 */
export function snippetFor(display: string, terms: string[]): string {
  if (!display) return '';
  const { folded, offsets } = foldWithOffsets(display);

  let at = -1;
  for (const term of terms) {
    at = folded.indexOf(term);
    if (at >= 0) break;
  }
  if (at < 0) {
    return display.length <= SNIPPET_RADIUS * 2
      ? display
      : `${display.slice(0, SNIPPET_RADIUS * 2).trimEnd()}…`;
  }

  const origin = offsets[at] ?? 0;
  const start = Math.max(0, origin - SNIPPET_RADIUS);
  const end = Math.min(display.length, origin + SNIPPET_RADIUS);
  return `${start > 0 ? '…' : ''}${display.slice(start, end).trim()}${end < display.length ? '…' : ''}`;
}

export interface SearchDocument {
  entityId: string;
  kind: EntityKind;
  title: string;
  body: string;
  /** Author, chat name, category — searchable but weighted below the title. */
  context: string;
  /** Timestamp used for recency ordering and date filtering. */
  sortAt: number;
}

export interface SearchHit {
  entityId: string;
  kind: EntityKind;
  title: string;
  snippet: string;
  context: string;
  sortAt: number;
  score: number;
}

export interface SearchOptions {
  kinds?: readonly EntityKind[];
  from?: number;
  to?: number;
  limit?: number;
  offset?: number;
  /** 'relevance' (default) or 'recent'. */
  order?: 'relevance' | 'recent';
}

/**
 * Describe a record for search.
 *
 * Returns null for kinds that aren't worth searching (trip members,
 * settlements), which keeps the results to things a person would look for.
 */
export function documentFor(
  kind: EntityKind,
  row: Record<string, unknown>,
): Omit<SearchDocument, 'entityId'> | null {
  const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

  switch (kind) {
    case 'events':
      return {
        kind,
        title: str(row.title),
        body: [str(row.notes), str(row.location)].filter(Boolean).join('\n'),
        context: str(row.location),
        sortAt: num(row.startsAt),
      };
    case 'notes': {
      // Index every level of a nested tag, so searching "ev" finds a note
      // tagged #ev/tamirat as well as one tagged #ev.
      const written = expandedTags(`${str(row.title)}\n${str(row.body)}`);
      const explicit = (Array.isArray(row.tags) ? row.tags : []).flatMap((t) =>
        expandedTags(`#${String(t)}`),
      );
      return {
        kind,
        title: str(row.title),
        body: str(row.body),
        context: [...new Set([...written, ...explicit])].join(' '),
        sortAt: num(row.updatedAt),
      };
    }
    case 'tasks':
      return {
        kind,
        title: str(row.title),
        body: str(row.notes),
        context: str(row.category),
        sortAt: num(row.dueAt) || num(row.updatedAt),
      };
    case 'chores':
      return {
        kind,
        title: str(row.title),
        body: '',
        context: 'chore',
        sortAt: num(row.nextDueAt) || num(row.updatedAt),
      };
    case 'shoppingItems':
      return {
        kind,
        title: str(row.name),
        body: str(row.note),
        context: [str(row.category), str(row.store)].filter(Boolean).join(' '),
        sortAt: num(row.updatedAt),
      };
    case 'links':
      return {
        kind,
        title: str(row.title) || str(row.url),
        body: [str(row.description), str(row.note), str(row.url)].filter(Boolean).join('\n'),
        context: [str(row.siteName), ...(Array.isArray(row.tags) ? row.tags : [])]
          .filter(Boolean)
          .join(' '),
        sortAt: num(row.updatedAt),
      };
    case 'archiveMessages':
      return {
        kind,
        title: str(row.chatName),
        body: str(row.body),
        context: [str(row.author), str(row.chatName)].filter(Boolean).join(' '),
        sortAt: num(row.sentAt),
      };
    case 'trips':
      return {
        kind,
        title: str(row.name),
        body: str(row.notes),
        context: str(row.currency),
        sortAt: num(row.startsAt) || num(row.updatedAt),
      };
    case 'expenses':
      return {
        kind,
        title: str(row.description),
        body: str(row.note),
        context: str(row.category),
        sortAt: num(row.spentAt),
      };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Searching in memory
// ---------------------------------------------------------------------------

/**
 * The words of a text as a search sees them: folded, accents gone, split on
 * anything that is not a letter or a digit.
 *
 * This is SQLite's `unicode61 remove_diacritics 2` tokenizer written out, so a
 * phone searching on its own and a server searching its index agree about what
 * a word is. It leans on native string functions rather than on
 * `foldWithOffsets` because it runs over every record there is.
 */
export function searchWords(text: string): string[] {
  return plainSearchText(text).match(/[\p{L}\p{N}\p{Co}]+/gu) ?? [];
}

/** The same folding with the punctuation left in. */
export function plainSearchText(text: string): string {
  if (!text) return '';
  return text
    .replace(/[ıİßẞ]/g, (ch) => FOLD_MAP[ch] ?? ch)
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '');
}

/** A document with its words already split out, so a query need not repeat it. */
export interface IndexedDocument extends SearchDocument {
  words: { title: string[]; body: string[]; context: string[] };
}

export function indexDocument(document: SearchDocument): IndexedDocument {
  return {
    ...document,
    words: {
      title: searchWords(document.title),
      body: searchWords(document.body),
      context: searchWords(document.context),
    },
  };
}

/** Consecutive words that all have to be there; the last may be unfinished. */
export interface SearchPhrase {
  words: string[];
  prefix: boolean;
}

/**
 * Read what was typed as the phrases to look for.
 *
 * Every bare word is a prefix, so "plumb" finds "plumber", and "quoted words"
 * have to stand together as written. A word with punctuation inside it is a
 * phrase too: "e-mail" is stored as "e" and "mail", so that is how it has to be
 * looked for.
 */
export function parseSearchQuery(raw: string): SearchPhrase[] {
  const phrases: SearchPhrase[] = [];
  const pattern = /"([^"]*)"|([^\s"]+)/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(raw)) !== null) {
    const quoted = match[1] !== undefined;
    const words = searchWords(quoted ? match[1]! : match[2]!);
    if (words.length > 0) phrases.push({ words, prefix: !quoted });
  }
  return phrases;
}

/** How many times a phrase occurs in one field. */
function occurrences(words: readonly string[], phrase: SearchPhrase): number {
  const length = phrase.words.length;
  let found = 0;

  for (let start = 0; start + length <= words.length; start++) {
    let matches = true;
    for (let i = 0; i < length; i++) {
      const wanted = phrase.words[i]!;
      const actual = words[start + i]!;
      const ok = phrase.prefix && i === length - 1 ? actual.startsWith(wanted) : actual === wanted;
      if (!ok) {
        matches = false;
        break;
      }
    }
    if (matches) found++;
  }
  return found;
}

/** Title above body, body above context — the weights the index uses too. */
const WEIGHTS = { title: 10, body: 3, context: 1 } as const;
const K1 = 1.2;
const B = 0.75;

/**
 * Search a set of documents, best match first.
 *
 * Every word (or quoted phrase) must occur somewhere in a document for it to
 * count. The ranking is BM25 with the same constants and column weights as the
 * server's index, so moving a project between the two does not shuffle results.
 */
export function searchIndexed(
  documents: readonly IndexedDocument[],
  query: string,
  options: SearchOptions = {},
): { total: number; hits: SearchHit[] } {
  const phrases = parseSearchQuery(query);
  if (phrases.length === 0 || documents.length === 0) return { total: 0, hits: [] };

  const rarity = phrases.map(() => 0);
  let totalWords = 0;
  const matched: { document: IndexedDocument; weights: number[]; length: number }[] = [];

  for (const document of documents) {
    const { title, body, context } = document.words;
    const length = title.length + body.length + context.length;
    totalWords += length;

    const weights = phrases.map(
      (phrase) =>
        occurrences(title, phrase) * WEIGHTS.title +
        occurrences(body, phrase) * WEIGHTS.body +
        occurrences(context, phrase) * WEIGHTS.context,
    );
    weights.forEach((weight, i) => {
      if (weight > 0) rarity[i]!++;
    });

    if (weights.some((weight) => weight === 0)) continue;
    if (options.kinds?.length && !options.kinds.includes(document.kind)) continue;
    if (options.from !== undefined && document.sortAt < options.from) continue;
    if (options.to !== undefined && document.sortAt > options.to) continue;
    matched.push({ document, weights, length });
  }

  const average = totalWords / documents.length || 1;
  const importance = rarity.map((count) =>
    // A word that is in most documents would score below zero, i.e. make a
    // match worse than no match; the index floors it, so this does too.
    Math.max(1e-6, Math.log((documents.length - count + 0.5) / (count + 0.5))),
  );

  const scored = matched.map(({ document, weights, length }) => ({
    document,
    score: weights.reduce(
      (sum, weight, i) =>
        sum + (importance[i]! * weight * (K1 + 1)) / (weight + K1 * (1 - B + (B * length) / average)),
      0,
    ),
  }));

  scored.sort((a, b) =>
    options.order === 'recent'
      ? b.document.sortAt - a.document.sortAt
      : b.score - a.score || b.document.sortAt - a.document.sortAt,
  );

  const offset = Math.max(options.offset ?? 0, 0);
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const terms = queryTerms(query);

  return {
    total: scored.length,
    hits: scored.slice(offset, offset + limit).map(({ document, score }) => ({
      entityId: document.entityId,
      kind: document.kind,
      title: document.title,
      snippet: snippetFor(document.body, terms),
      context: document.context,
      sortAt: document.sortAt,
      score,
    })),
  };
}

type SearchableRow = Record<string, unknown> & { id: string; deleted: boolean };

/** What one project holds, as far as searching it is concerned. */
export interface SearchableProject {
  id: string;
  entities: Partial<Record<EntityKind, Record<string, SearchableRow>>>;
}

export interface ProjectHit extends SearchHit {
  projectId: string;
}

/** Whole days begin at another moment in another time zone, but have the same date. */
function onThisPhone(kind: EntityKind, row: SearchableRow): SearchableRow {
  if (kind === 'events') return planHere(row as SearchableRow & EventItem);
  if (kind === 'chores') return { ...row, nextDueAt: sameDate(Number(row.nextDueAt), deviceOffset) };
  return row;
}

/**
 * Records never change in place, an edit makes a new one, so the words of a
 * record only ever have to be split out once.
 */
const indexed = new WeakMap<object, IndexedDocument | null>();

/**
 * Search everything on this phone at once.
 *
 * Across projects, because the question is usually "where did we write that
 * down?" and which project it was in is part of what has been forgotten.
 */
export function searchProjects(
  projects: readonly SearchableProject[],
  query: string,
  options: SearchOptions = {},
): { total: number; hits: ProjectHit[] } {
  const documents: IndexedDocument[] = [];
  const projectOf = new Map<string, string>();

  for (const project of projects) {
    for (const [kind, rows] of Object.entries(project.entities) as [EntityKind, Record<string, SearchableRow>][]) {
      for (const row of Object.values(rows)) {
        if (row.deleted) continue;
        let document = indexed.get(row);
        if (document === undefined) {
          const described = documentFor(kind, onThisPhone(kind, row));
          document = described && indexDocument({ ...described, entityId: row.id });
          indexed.set(row, document);
        }
        if (!document) continue;
        documents.push(document);
        projectOf.set(`${kind}:${row.id}`, project.id);
      }
    }
  }

  const { total, hits } = searchIndexed(documents, query, options);
  return {
    total,
    hits: hits.map((hit) => ({ ...hit, projectId: projectOf.get(`${hit.kind}:${hit.entityId}`)! })),
  };
}
