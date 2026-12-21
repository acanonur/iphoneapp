import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { CORE_SCHEMA_SQL, EXTRAS_SCHEMA_SQL, PRAGMAS_SQL, SCHEMA_VERSION } from './schema.js';
import type { Db, SqlValue, Statement } from './database.js';

export { Store, newId, type AuthenticatedUser } from './store.js';

const SCHEMA_SQL = CORE_SCHEMA_SQL + EXTRAS_SCHEMA_SQL;

/** `node:sqlite` behind the interface the sync code is written against. */
export class NodeDatabase implements Db {
  private inTransaction = false;

  constructor(private readonly raw: DatabaseSync) {}

  prepare(sql: string): Statement {
    const statement = this.raw.prepare(sql);
    return {
      run: (...params: SqlValue[]) => statement.run(...params),
      get: (...params: SqlValue[]) => statement.get(...params) as Record<string, unknown> | undefined,
      all: (...params: SqlValue[]) => statement.all(...params) as Record<string, unknown>[],
    };
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  transaction<T>(work: () => T): T {
    if (this.inTransaction) return work();

    this.raw.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    try {
      const result = work();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  close(): void {
    this.raw.close();
  }
}

/**
 * Columns added after the first release.
 *
 * `CREATE TABLE IF NOT EXISTS` leaves an existing table alone, so new columns
 * have to be added explicitly or an upgraded server would fail on a database
 * that predates them. Every entry here is nullable or defaulted, which keeps
 * the upgrade a no-op for existing rows.
 */
const ADDED_COLUMNS: { table: string; column: string; definition: string }[] = [
  { table: 'events', column: 'calendar_set', definition: 'TEXT' },
  { table: 'notes', column: 'linked_event_id', definition: 'TEXT' },
  { table: 'tasks', column: 'defer_at', definition: 'INTEGER' },
];

function applyColumnMigrations(db: Db): void {
  for (const { table, column, definition } of ADDED_COLUMNS) {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (existing.length === 0) continue; // table itself is new; the schema made it
    if (existing.some((c) => c.name === column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * Bring an existing search index up to the current column list.
 *
 * FTS5 tables cannot be ALTERed, and `CREATE VIRTUAL TABLE IF NOT EXISTS`
 * leaves an existing one alone — so a database written before the display_
 * columns existed keeps a table the current INSERT does not fit. The index is
 * derived data, so the repair is to drop it and rebuild from the entity tables.
 *
 * Returns true when the caller needs to reindex.
 */
function migrateSearchIndex(db: Db): boolean {
  const columns = db.prepare('PRAGMA table_info(search_index)').all() as { name: string }[];
  if (columns.length === 0) return false; // brand new; SCHEMA_SQL just made it
  if (columns.some((c) => c.name === 'display_title')) return false;

  db.exec('DROP TABLE search_index');
  db.exec('DELETE FROM search_docs');
  db.exec(SCHEMA_SQL);
  return true;
}

export interface OpenedDatabase {
  db: NodeDatabase;
  /** The search index was rebuilt empty and needs repopulating. */
  needsReindex: boolean;
}

export function openDatabase(path: string): NodeDatabase {
  return openDatabaseWithStatus(path).db;
}

export function openDatabaseWithStatus(path: string): OpenedDatabase {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new NodeDatabase(new DatabaseSync(path));
  db.exec(PRAGMAS_SQL + SCHEMA_SQL);
  applyColumnMigrations(db);
  const needsReindex = migrateSearchIndex(db);
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(
    'schema_version',
    String(SCHEMA_VERSION),
  );
  return { db, needsReindex };
}
