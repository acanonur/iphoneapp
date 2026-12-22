/**
 * The Node server's full-text index, across everything in a space.
 *
 * What a word is, how a query is read and how a record is described all come
 * from shared/, because the phones search their own copy the same way. This
 * file is only the index: FTS5 does the matching, so a chat archive of tens of
 * thousands of messages is still searched in a few milliseconds.
 *
 * The index is maintained by the application rather than by SQL triggers.
 * External-content FTS5 requires the indexed text to match the base table byte
 * for byte, and folding breaks that.
 */

import type { Db, SqlValue } from './database.js';
import type { EntityKind } from '../../shared/src/types.js';
import {
  documentFor,
  foldSearchText,
  foldWithOffsets,
  parseSearchQuery,
  queryTerms,
  snippetFor,
  type SearchDocument as SharedDocument,
  type SearchHit,
  type SearchOptions,
} from '../../shared/src/search.js';

export { documentFor, foldSearchText, foldWithOffsets, snippetFor, type SearchHit, type SearchOptions };

export interface SearchDocument extends SharedDocument {
  spaceId: string;
}

/**
 * Turn whatever the user typed into a safe FTS5 MATCH expression.
 *
 * Only words ever reach the expression, each inside quotes, so a stray `"` or
 * `*` in the box can never become a syntax error.
 */
export function buildFtsQuery(raw: string): string | null {
  const phrases = parseSearchQuery(raw);
  if (phrases.length === 0) return null;
  return phrases.map(({ words, prefix }) => `"${words.join(' ')}"${prefix ? '*' : ''}`).join(' ');
}

export class SearchIndex {
  constructor(private readonly db: Db) {}

  /** Insert or replace one document. Deleted entities are removed entirely. */
  upsert(doc: SearchDocument): void {
    const docId = this.docId(doc.entityId);
    this.db.prepare('DELETE FROM search_index WHERE rowid = ?').run(docId);
    this.db
      .prepare(
        `INSERT INTO search_index
           (rowid, title, body, context,
            display_title, display_body, display_context,
            entity_id, space_id, kind, sort_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        docId,
        foldSearchText(doc.title),
        foldSearchText(doc.body),
        foldSearchText(doc.context),
        doc.title,
        doc.body,
        doc.context,
        doc.entityId,
        doc.spaceId,
        doc.kind,
        doc.sortAt,
      );
  }

  remove(entityId: string): void {
    const row = this.db
      .prepare('SELECT doc_id FROM search_docs WHERE entity_id = ?')
      .get(entityId) as { doc_id: number } | undefined;
    if (!row) return;
    this.db.prepare('DELETE FROM search_index WHERE rowid = ?').run(row.doc_id);
  }

  /**
   * Forget the words of what has been deleted or changed. Up to then the index
   * only notes that they no longer count. Without anything new it does nothing.
   */
  tidy(): void {
    this.db.exec("INSERT INTO search_index(search_index) VALUES ('optimize')");
  }

  /** Forget everything that belongs to one space. */
  removeSpace(spaceId: string): void {
    const rows = this.db
      .prepare('SELECT rowid AS doc_id FROM search_index WHERE space_id = ?')
      .all(spaceId) as { doc_id: number }[];
    for (const row of rows) {
      this.db.prepare('DELETE FROM search_index WHERE rowid = ?').run(row.doc_id);
      this.db.prepare('DELETE FROM search_docs WHERE doc_id = ?').run(row.doc_id);
    }
  }

  private docId(entityId: string): number {
    const existing = this.db
      .prepare('SELECT doc_id FROM search_docs WHERE entity_id = ?')
      .get(entityId) as { doc_id: number } | undefined;
    if (existing) return existing.doc_id;

    this.db.prepare('INSERT INTO search_docs (entity_id) VALUES (?)').run(entityId);
    const created = this.db
      .prepare('SELECT doc_id FROM search_docs WHERE entity_id = ?')
      .get(entityId) as { doc_id: number };
    return created.doc_id;
  }

  search(spaceId: string, query: string, options: SearchOptions = {}): SearchHit[] {
    const match = buildFtsQuery(query);
    if (!match) return [];

    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const offset = Math.max(options.offset ?? 0, 0);

    const where: string[] = ['search_index MATCH ?', 'space_id = ?'];
    const params: SqlValue[] = [match, spaceId];

    if (options.kinds?.length) {
      where.push(`kind IN (${options.kinds.map(() => '?').join(', ')})`);
      params.push(...options.kinds);
    }
    if (options.from !== undefined) {
      where.push('sort_at >= ?');
      params.push(options.from);
    }
    if (options.to !== undefined) {
      where.push('sort_at <= ?');
      params.push(options.to);
    }

    // Weight the title above the body and the context below it.
    const order =
      options.order === 'recent'
        ? 'sort_at DESC'
        : 'bm25(search_index, 10.0, 3.0, 1.0) ASC, sort_at DESC';

    const sql = `
      SELECT entity_id, kind, display_title, display_body, display_context, sort_at,
             bm25(search_index, 10.0, 3.0, 1.0) AS score
      FROM search_index
      WHERE ${where.join(' AND ')}
      ORDER BY ${order}
      LIMIT ? OFFSET ?`;

    const rows = this.db.prepare(sql).all(...params, limit, offset) as unknown as {
      entity_id: string;
      kind: string;
      display_title: string;
      display_body: string;
      display_context: string;
      sort_at: number;
      score: number;
    }[];

    const terms = queryTerms(query);

    return rows.map((r) => ({
      entityId: r.entity_id,
      kind: r.kind as EntityKind,
      title: r.display_title,
      snippet: snippetFor(r.display_body, terms),
      context: r.display_context,
      sortAt: r.sort_at,
      score: -r.score,
    }));
  }

  /** Total matches, for "showing 50 of 1,284". */
  count(spaceId: string, query: string, options: SearchOptions = {}): number {
    const match = buildFtsQuery(query);
    if (!match) return 0;

    const where: string[] = ['search_index MATCH ?', 'space_id = ?'];
    const params: SqlValue[] = [match, spaceId];
    if (options.kinds?.length) {
      where.push(`kind IN (${options.kinds.map(() => '?').join(', ')})`);
      params.push(...options.kinds);
    }
    if (options.from !== undefined) {
      where.push('sort_at >= ?');
      params.push(options.from);
    }
    if (options.to !== undefined) {
      where.push('sort_at <= ?');
      params.push(options.to);
    }

    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM search_index WHERE ${where.join(' AND ')}`)
      .get(...params) as { n: number };
    return row.n;
  }
}
