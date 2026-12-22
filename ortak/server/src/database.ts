/**
 * The small part of SQLite that sharing a project needs.
 *
 * The same sync code runs in two places: on Node, against a file, and in the
 * hosted service, against the database inside a Durable Object. Those two speak
 * the same SQL but differ in how you prepare a statement and in who is allowed
 * to open a transaction, so everything above this line talks to this interface
 * and neither host leaks into it.
 */

export type SqlValue = string | number | null;

export interface Statement {
  run(...params: SqlValue[]): unknown;
  get(...params: SqlValue[]): Record<string, unknown> | undefined;
  all(...params: SqlValue[]): Record<string, unknown>[];
}

export interface Db {
  prepare(sql: string): Statement;
  exec(sql: string): void;
  /**
   * Run `work` so that all of its writes land or none do.
   *
   * Throwing rolls back. Called inside another transaction it simply joins it,
   * so a step that is safe on its own stays safe as part of something bigger.
   */
  transaction<T>(work: () => T): T;
}
