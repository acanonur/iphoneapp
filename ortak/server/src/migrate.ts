/**
 * Making a database fit the code that is about to use it.
 *
 * Both hosts do this: the Node server when it starts, and the hosted service
 * whenever it wakes a project that an older version has written.
 */

import type { Db, SqlValue } from './database.js';
import { ENTITY_SPECS, toColumns } from './entities.js';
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
  { table: 'users', column: 'attempt_hash', definition: 'TEXT' },
  { table: 'spaces', column: 'lost_from', definition: 'INTEGER' },
  { table: 'spaces', column: 'lost_to', definition: 'INTEGER' },
  ...Object.values(ENTITY_SPECS).map(({ table }) => ({
    table,
    column: 'changed_by_others',
    definition: 'INTEGER NOT NULL DEFAULT 0',
  })),
];

function addColumns(db: Db): void {
  for (const { table, column, definition } of ADDED_COLUMNS) {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (existing.some((c) => c.name === column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/** Up to version 2, a deleted record could still say what it used to say. */
function blankDeleted(db: Db): void {
  for (const spec of Object.values(ENTITY_SPECS)) {
    const { values } = toColumns(spec, { id: 'any', updatedAt: 0, deleted: true });
    const changes = Object.keys(values).map((column) => `${column} = ?`);
    db.prepare(`UPDATE ${spec.table} SET ${changes.join(', ')} WHERE deleted = 1`).run(
      ...(Object.values(values) as SqlValue[]),
    );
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
  const before = schemaVersion(db);
  db.exec(schemaSql);
  addColumns(db);
  if (before === 1 || before === 2) blankDeleted(db);
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
}
