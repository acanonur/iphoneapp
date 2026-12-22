/**
 * Making a database fit the code that is about to use it.
 *
 * Both hosts do this: the Node server when it starts, and the hosted service
 * whenever it wakes a project that an older version has written.
 */

import type { Db } from './database.js';
import { SCHEMA_VERSION } from './schema.js';

/**
 * Columns added after the first release.
 *
 * `CREATE TABLE IF NOT EXISTS` leaves an existing table alone, so new columns
 * have to be added explicitly or an upgraded server would fail on a database
 * that predates them. Every entry here is nullable or defaulted, which keeps
 * the upgrade a no-op for existing rows.
 *
 * Adding one? Raise `SCHEMA_VERSION` too: the hosted service only looks here
 * when that has changed.
 */
const ADDED_COLUMNS: { table: string; column: string; definition: string }[] = [
  { table: 'events', column: 'calendar_set', definition: 'TEXT' },
  { table: 'notes', column: 'linked_event_id', definition: 'TEXT' },
  { table: 'tasks', column: 'defer_at', definition: 'INTEGER' },
];

function addColumns(db: Db): void {
  for (const { table, column, definition } of ADDED_COLUMNS) {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (existing.some((c) => c.name === column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/** The version of the schema a database was last fitted to, or 0 for an empty one. */
export function schemaVersion(db: Db): number {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").get();
  if (!exists) return 0;
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
  return Number(row?.value ?? 1);
}

/** Create the tables that are missing and add what the others lack. */
export function bringUpToDate(db: Db, schemaSql: string): void {
  db.exec(schemaSql);
  addColumns(db);
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
}
