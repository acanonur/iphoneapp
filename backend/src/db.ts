import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, renameSync, rmSync, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { PRACTICE_PREFIX } from './destinations.js';
import type { Language, Profile, SecretaryTask, TranscriptLine } from './types.js';

type SqlValue = string | number | null;
type Row = Record<string, SqlValue>;

/**
 * One column of the `tasks` table: how it is declared, and how its value moves
 * between the row and the task. Every statement below is generated from this
 * list, so a column cannot be added in one place and forgotten in another.
 */
interface Column {
  name: string;
  /** SQL type and constraints, as used both in CREATE TABLE and ALTER TABLE. */
  definition: string;
  /** False for the columns that are set once, when the row is inserted. */
  mutable: boolean;
  toSql(task: SecretaryTask): SqlValue;
}

const DAY_MS = 86_400_000;
/** What a copy leaves free on the disk: the server itself has to go on writing. */
const ROOM_TO_WORK = 20 * 1024 * 1024;

/** How many bytes can still be written in this folder. Infinity where the system does not say. */
export function roomAt(folder: string): number {
  const { blocks, bavail, bsize } = statfsSync(folder);
  return blocks > 0 ? bavail * bsize : Infinity;
}

/** Whether something could not be written because the disk is full. */
export function isDiskFull(error: unknown): boolean {
  return (error as { errcode?: unknown } | null)?.errcode === 13; // SQLITE_FULL
}

/** Conditions for the queries below: a call that is not over yet; one that is only acted out (tasks.ts). */
const ACTIVE_CALL = "kind = 'call' AND status IN ('queued', 'dialing', 'in_progress')";
const PRACTICE_CALL = `(simulated = 1 AND direction = 'outbound' AND phone_number LIKE '${PRACTICE_PREFIX}___')`;

/** "2026-12-25", by the clock everybody shares. */
export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "2026-12" */
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

function parseLines(value: SqlValue | undefined): TranscriptLine[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry): TranscriptLine[] => {
      if (!entry || typeof entry !== 'object') return [];
      const { role, text } = entry as { role?: unknown; text?: unknown };
      if ((role !== 'assistant' && role !== 'other') || typeof text !== 'string') return [];
      return [{ role, text }];
    });
  } catch {
    return [];
  }
}

const COLUMNS: Column[] = [
  { name: 'id', definition: 'TEXT PRIMARY KEY', mutable: false, toSql: (t) => t.id },
  { name: 'device_id', definition: 'TEXT NOT NULL', mutable: false, toSql: (t) => t.deviceId },
  {
    name: 'kind',
    definition: "TEXT NOT NULL DEFAULT 'call'",
    mutable: false,
    toSql: (t) => t.kind,
  },
  { name: 'goal', definition: 'TEXT NOT NULL', mutable: true, toSql: (t) => t.goal },
  {
    // NOT NULL from the first schema, so "no number" is stored as ''.
    name: 'phone_number',
    definition: "TEXT NOT NULL DEFAULT ''",
    mutable: true,
    toSql: (t) => t.phoneNumber ?? '',
  },
  { name: 'language', definition: 'TEXT NOT NULL', mutable: true, toSql: (t) => t.language },
  {
    name: 'summary_language',
    definition: 'TEXT NOT NULL',
    mutable: true,
    toSql: (t) => t.summaryLanguage,
  },
  { name: 'user_name', definition: 'TEXT', mutable: true, toSql: (t) => t.userName },
  { name: 'status', definition: 'TEXT NOT NULL', mutable: true, toSql: (t) => t.status },
  {
    name: 'direction',
    definition: "TEXT NOT NULL DEFAULT 'outbound'",
    mutable: false,
    toSql: (t) => t.direction,
  },
  {
    name: 'simulated',
    definition: 'INTEGER NOT NULL DEFAULT 0',
    mutable: true,
    toSql: (t) => (t.simulated ? 1 : 0),
  },
  {
    name: 'provider_call_id',
    definition: 'TEXT',
    mutable: true,
    toSql: (t) => t.providerCallId,
  },
  { name: 'document_text', definition: 'TEXT', mutable: true, toSql: (t) => t.documentText },
  {
    name: 'lines_json',
    definition: 'TEXT',
    mutable: true,
    toSql: (t) => (t.lines.length ? JSON.stringify(t.lines) : null),
  },
  { name: 'transcript', definition: 'TEXT', mutable: true, toSql: (t) => t.transcript },
  { name: 'summary', definition: 'TEXT', mutable: true, toSql: (t) => t.summary },
  { name: 'summary_source', definition: 'TEXT', mutable: true, toSql: (t) => t.summarySource },
  { name: 'result', definition: 'TEXT', mutable: true, toSql: (t) => t.result },
  { name: 'todo', definition: 'TEXT', mutable: true, toSql: (t) => t.todo },
  { name: 'todo_when', definition: 'TEXT', mutable: true, toSql: (t) => t.todoWhen },
  { name: 'due_at', definition: 'TEXT', mutable: false, toSql: (t) => t.dueAt },
  { name: 'outcome', definition: 'TEXT', mutable: true, toSql: (t) => t.outcome },
  {
    name: 'duration_seconds',
    definition: 'INTEGER',
    mutable: true,
    toSql: (t) => t.durationSeconds,
  },
  { name: 'error', definition: 'TEXT', mutable: true, toSql: (t) => t.error },
  { name: 'error_code', definition: 'TEXT', mutable: true, toSql: (t) => t.errorCode },
  { name: 'created_at', definition: 'TEXT NOT NULL', mutable: false, toSql: (t) => t.createdAt },
  { name: 'updated_at', definition: 'TEXT NOT NULL', mutable: true, toSql: (t) => t.updatedAt },
];

const MUTABLE_COLUMNS = COLUMNS.filter((c) => c.mutable);

function text(row: Row, column: string): string | null {
  const value = row[column];
  return typeof value === 'string' ? value : null;
}

function rowToTask(row: Row): SecretaryTask {
  const duration = row['duration_seconds'];
  return {
    id: text(row, 'id') ?? '',
    deviceId: text(row, 'device_id') ?? '',
    kind: (text(row, 'kind') ?? 'call') as SecretaryTask['kind'],
    goal: text(row, 'goal') ?? '',
    phoneNumber: text(row, 'phone_number') || null,
    language: (text(row, 'language') ?? 'de') as Language,
    summaryLanguage: (text(row, 'summary_language') ?? 'en') as Language,
    userName: text(row, 'user_name'),
    status: (text(row, 'status') ?? 'failed') as SecretaryTask['status'],
    direction: text(row, 'direction') === 'inbound' ? 'inbound' : 'outbound',
    simulated: row['simulated'] === 1,
    providerCallId: text(row, 'provider_call_id'),
    documentText: text(row, 'document_text'),
    lines: parseLines(row['lines_json']),
    transcript: text(row, 'transcript'),
    summary: text(row, 'summary'),
    summarySource: text(row, 'summary_source') as SecretaryTask['summarySource'],
    result: text(row, 'result'),
    todo: text(row, 'todo'),
    todoWhen: text(row, 'todo_when'),
    dueAt: text(row, 'due_at'),
    outcome: text(row, 'outcome') as SecretaryTask['outcome'],
    durationSeconds: typeof duration === 'number' ? duration : null,
    error: text(row, 'error'),
    errorCode: text(row, 'error_code') as SecretaryTask['errorCode'],
    createdAt: text(row, 'created_at') ?? '',
    updatedAt: text(row, 'updated_at') ?? '',
  };
}

function rowToProfile(row: Row): Profile {
  const language = text(row, 'language');
  const callLanguage = text(row, 'call_language');
  return {
    deviceId: text(row, 'device_id') ?? '',
    name: text(row, 'name'),
    language: language === 'de' || language === 'tr' ? language : 'en',
    callLanguage:
      callLanguage === 'de' || callLanguage === 'tr' || callLanguage === 'en' ? callLanguage : null,
    answerCalls: row['answer_calls'] === 1,
    answerCallsReal: row['answer_calls'] === 1 && row['answer_calls_real'] === 1,
    answerNote: text(row, 'answer_note'),
    updatedAt: text(row, 'updated_at') ?? '',
  };
}

/**
 * One phone on a server for everybody. There is no name, no address and no
 * password: the phone was given a random key when it first connected, and
 * whoever has that key is this user. The key itself is not kept — only a
 * fingerprint of it, which cannot be turned back into the key.
 */
export interface Account {
  id: string;
  /** Days, not times: enough to clean up by, and nothing more. */
  createdOn: string;
  seenOn: string;
}

/** Everybody together, where a counter otherwise belongs to one account. */
export const EVERYBODY = '';

export class TaskStore {
  private db: DatabaseSync;
  private closed = false;

  constructor(path: string) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.db = new DatabaseSync(path);
    // What is deleted is overwritten, not just marked as free space.
    this.db.exec('PRAGMA secure_delete = ON');
    this.migrate();
  }

  /**
   * The first version of this backend only knew about calls and stored them in
   * a `calls` table. Existing databases are carried forward rather than
   * dropped: rename the table, then add whatever columns it is missing.
   */
  private migrate(): void {
    const tables = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as unknown as { name: string }[];
    const names = new Set(tables.map((t) => t.name));
    if (names.has('calls') && !names.has('tasks')) {
      this.db.exec('ALTER TABLE calls RENAME TO tasks');
    }

    this.db.exec(
      `CREATE TABLE IF NOT EXISTS tasks (${COLUMNS.map((c) => `${c.name} ${c.definition}`).join(', ')})`,
    );

    const existing = new Set(
      (this.db.prepare('PRAGMA table_info(tasks)').all() as unknown as { name: string }[]).map(
        (c) => c.name,
      ),
    );
    for (const column of COLUMNS) {
      if (!existing.has(column.name)) {
        this.db.exec(`ALTER TABLE tasks ADD COLUMN ${column.name} ${column.definition}`);
      }
    }

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_tasks_device ON tasks(device_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_tasks_provider ON tasks(provider_call_id);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS profiles (
        device_id TEXT PRIMARY KEY,
        name TEXT,
        language TEXT NOT NULL DEFAULT 'en',
        answer_calls INTEGER NOT NULL DEFAULT 0,
        answer_note TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        key_hash TEXT NOT NULL UNIQUE,
        created_on TEXT NOT NULL,
        seen_on TEXT NOT NULL,
        wiped INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS counters (
        account TEXT NOT NULL,
        period TEXT NOT NULL,
        name TEXT NOT NULL,
        value INTEGER NOT NULL,
        PRIMARY KEY (account, period, name)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS deleted_calls (
        provider_call_id TEXT PRIMARY KEY,
        deleted_on TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS do_not_call (
        number TEXT PRIMARY KEY,
        since TEXT NOT NULL
      );
    `);
    // Added after the table first shipped: an existing database gains the column.
    const profileColumns = this.db.prepare('PRAGMA table_info(profiles)').all() as Row[];
    if (!profileColumns.some((column) => column['name'] === 'call_language')) {
      this.db.exec('ALTER TABLE profiles ADD COLUMN call_language TEXT');
    }
    // An answering switch from before this column is taken as made during a
    // simulation: real callers go to the phone service only once the owner
    // has switched it on again, and so been asked.
    if (!profileColumns.some((column) => column['name'] === 'answer_calls_real')) {
      this.db.exec('ALTER TABLE profiles ADD COLUMN answer_calls_real INTEGER NOT NULL DEFAULT 0');
    }
  }

  // MARK: Tasks

  create(task: SecretaryTask): void {
    this.unwipe(task.deviceId);
    this.db
      .prepare(
        `INSERT INTO tasks (${COLUMNS.map((c) => c.name).join(', ')})
         VALUES (${COLUMNS.map(() => '?').join(', ')})`,
      )
      .run(...COLUMNS.map((c) => c.toSql(task)));
  }

  get(id: string): SecretaryTask | undefined {
    if (this.closed) return undefined;
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row | undefined;
    return row ? rowToTask(row) : undefined;
  }

  findByProviderCallId(providerCallId: string): SecretaryTask | undefined {
    if (this.closed) return undefined;
    const row = this.db
      .prepare('SELECT * FROM tasks WHERE provider_call_id = ?')
      .get(providerCallId) as Row | undefined;
    return row ? rowToTask(row) : undefined;
  }

  listByDevice(deviceId: string, limit = 100): SecretaryTask[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        'SELECT * FROM tasks WHERE device_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
      )
      .all(deviceId, limit) as unknown as Row[];
    return rows.map(rowToTask);
  }

  /** Calls that are still under way, oldest first — for the reconciler. */
  listActiveCalls(): SecretaryTask[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks
         WHERE kind = 'call' AND status IN ('queued', 'dialing', 'in_progress')
         ORDER BY created_at ASC`,
      )
      .all() as unknown as Row[];
    return rows.map(rowToTask);
  }

  /** Finished calls that never got a report — the server stopped while it was being written. */
  listUnreportedCalls(): SecretaryTask[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks
         WHERE kind = 'call' AND status = 'completed' AND summary_source IS NULL
         ORDER BY created_at DESC LIMIT 20`,
      )
      .all() as unknown as Row[];
    return rows.map(rowToTask);
  }

  /** Letters, messages and forms that were accepted but never worked on. */
  listQueuedDocuments(): SecretaryTask[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks
         WHERE status = 'queued' AND kind IN ('letter', 'message', 'form', 'followup')
         ORDER BY created_at ASC`,
      )
      .all() as unknown as Row[];
    return rows.map(rowToTask);
  }

  /** How many real outbound calls were started since `sinceIso`. */
  countOutboundCallsSince(sinceIso: string): number {
    if (this.closed) return 0;
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM tasks
         WHERE kind = 'call' AND direction = 'outbound' AND simulated = 0 AND created_at >= ?`,
      )
      .get(sinceIso) as { n: number } | undefined;
    return row?.n ?? 0;
  }

  /** Calls the secretary placed since `sinceIso`, whatever became of them. The oldest comes first. */
  listCallsSince(sinceIso: string): SecretaryTask[] {
    if (this.closed) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks
         WHERE kind = 'call' AND direction = 'outbound' AND created_at >= ?
         ORDER BY created_at ASC`,
      )
      .all(sinceIso) as unknown as Row[];
    return rows.map(rowToTask);
  }

  update(id: string, patch: Partial<SecretaryTask>): SecretaryTask | undefined {
    if (this.closed) return undefined;
    const current = this.get(id);
    if (!current) return undefined;
    const next: SecretaryTask = {
      ...current,
      ...patch,
      id: current.id,
      deviceId: current.deviceId,
      kind: current.kind,
      direction: current.direction,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `UPDATE tasks SET ${MUTABLE_COLUMNS.map((c) => `${c.name} = ?`).join(', ')} WHERE id = ?`,
      )
      .run(...MUTABLE_COLUMNS.map((c) => c.toSql(next)), id);
    return next;
  }

  /**
   * Deletes a task for good. A call is remembered by the phone service's
   * number for it — nothing else — so that a call answered while this server
   * was away is not fetched and filed a second time.
   */
  deleteTask(id: string): boolean {
    if (this.closed) return false;
    const task = this.get(id);
    if (!task) return false;
    if (task.providerCallId && !task.simulated) {
      this.db
        .prepare('INSERT OR IGNORE INTO deleted_calls (provider_call_id, deleted_on) VALUES (?, ?)')
        .run(task.providerCallId, dayOf(new Date()));
    }
    this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    return true;
  }

  wasDeleted(providerCallId: string): boolean {
    if (this.closed) return false;
    return (
      this.db
        .prepare('SELECT 1 AS found FROM deleted_calls WHERE provider_call_id = ?')
        .get(providerCallId) !== undefined
    );
  }

  /** Every task of one owner, however many there are. */
  listAllOf(deviceId: string): SecretaryTask[] {
    return this.listByDevice(deviceId, -1);
  }

  /**
   * Tasks nobody has touched since `beforeIso`. Nothing that is still going on,
   * and nothing on somebody's list that is still to come: what has a day of its
   * own counts from there, and what has none stays until `listBeforeIso`.
   */
  deleteTasksBefore(beforeIso: string, listBeforeIso = beforeIso): number {
    if (this.closed) return 0;
    const rows = this.db
      .prepare(
        `SELECT id FROM tasks
         WHERE status NOT IN ('queued', 'dialing', 'in_progress')
           AND updated_at < CASE WHEN status = 'scheduled' AND due_at IS NULL THEN ? ELSE ? END
           AND COALESCE(due_at, '') < ?`,
      )
      .all(listBeforeIso, beforeIso, beforeIso) as unknown as { id: string }[];
    for (const row of rows) this.deleteTask(row.id);
    return rows.length;
  }

  /**
   * Deletes every call with a number, whoever had it placed: somebody who was
   * called has asked for it. Nothing that is still going on.
   */
  deleteCallsWith(number: string): number {
    if (this.closed) return 0;
    const rows = this.db
      .prepare(
        `SELECT id FROM tasks
         WHERE phone_number = ? AND status NOT IN ('queued', 'dialing', 'in_progress')`,
      )
      .all(number) as unknown as { id: string }[];
    for (const row of rows) this.deleteTask(row.id);
    return rows.length;
  }

  countTasks(deviceId: string): number {
    return this.countWhere('1 = 1', deviceId);
  }

  /**
   * Calls that are being placed or held right now: one owner's, or
   * everybody's. Practice calls are left out: they take no line.
   */
  countActiveCalls(deviceId: string | null = null): number {
    return this.countWhere(`${ACTIVE_CALL} AND NOT ${PRACTICE_CALL}`, deviceId);
  }

  countActivePracticeCalls(deviceId: string): number {
    return this.countWhere(`${ACTIVE_CALL} AND ${PRACTICE_CALL}`, deviceId);
  }

  private countWhere(condition: string, deviceId: string | null): number {
    if (this.closed) return 0;
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM tasks WHERE ${condition}${deviceId === null ? '' : ' AND device_id = ?'}`,
      )
      .get(...(deviceId === null ? [] : [deviceId])) as { n: number } | undefined;
    return row?.n ?? 0;
  }

  // MARK: Accounts and counters (a server for everybody)

  createAccount(id: string, keyHash: string, now = new Date()): Account {
    const today = dayOf(now);
    this.db
      .prepare('INSERT INTO accounts (id, key_hash, created_on, seen_on) VALUES (?, ?, ?, ?)')
      .run(id, keyHash, today, today);
    return { id, createdOn: today, seenOn: today };
  }

  /** Whose key this is. */
  accountByKey(keyHash: string): Account | undefined {
    if (this.closed) return undefined;
    const row = this.db
      .prepare('SELECT id, created_on, seen_on FROM accounts WHERE key_hash = ?')
      .get(keyHash) as { id: string; created_on: string; seen_on: string } | undefined;
    return row && { id: row.id, createdOn: row.created_on, seenOn: row.seen_on };
  }

  /** Notes the day, so that a phone nobody uses any more can be forgotten. */
  noteSeen({ id, seenOn }: Account, now = new Date()): void {
    const today = dayOf(now);
    if (this.closed || seenOn === today) return;
    this.db.prepare('UPDATE accounts SET seen_on = ? WHERE id = ?').run(today, id);
  }

  /** The user who goes by this short number in the log. None, should there ever be two. */
  accountByShortNumber(short: string): string | undefined {
    if (this.closed) return undefined;
    const rows = this.db
      .prepare('SELECT id FROM accounts WHERE substr(id, 1, ?) = ? LIMIT 2')
      .all(short.length, short) as unknown as { id: string }[];
    return rows.length === 1 ? rows[0]!.id : undefined;
  }

  countAccounts(): number {
    if (this.closed) return 0;
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number };
    return row.n;
  }

  /**
   * Deletes everything a user has here: tasks, conversations, name, settings.
   * The random number the user goes by stays until the month is over, with
   * how much of the monthly allowance is used up and nothing else — otherwise
   * "delete my data" would be a way to get free calls without end. `stays`:
   * somebody who has been shut out would come in again with a new number.
   */
  wipe(accountId: string, { stays = false }: { stays?: boolean } = {}): void {
    if (this.closed) return;
    this.allOrNothing(() => {
      this.wipeRows(accountId);
      if (!stays) this.db.prepare('UPDATE accounts SET wiped = 1 WHERE id = ?').run(accountId);
    });
  }

  private wipeRows(accountId: string): void {
    for (const task of this.listAllOf(accountId)) this.deleteTask(task.id);
    this.db.prepare('DELETE FROM profiles WHERE device_id = ?').run(accountId);
  }

  /** Several changes that belong together: all of them are made, or none. */
  private allOrNothing(changes: () => void): void {
    this.db.exec('BEGIN');
    try {
      changes();
      this.db.exec('COMMIT');
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // SQLite has done that itself, on a full disk for example. What is
        // worth telling is what went wrong before.
      }
      throw error;
    }
  }

  /** The user is active again: the account is no longer one that waits to be removed. */
  private unwipe(accountId: string): void {
    this.db.prepare('UPDATE accounts SET wiped = 0 WHERE id = ? AND wiped = 1').run(accountId);
  }

  counter(account: string, period: string, name: string): number {
    if (this.closed) return 0;
    const row = this.db
      .prepare('SELECT value FROM counters WHERE account = ? AND period = ? AND name = ?')
      .get(account, period, name) as { value: number } | undefined;
    return row?.value ?? 0;
  }

  addToCounter(account: string, period: string, name: string, amount = 1): void {
    if (this.closed || amount === 0) return;
    this.db
      .prepare(
        `INSERT INTO counters (account, period, name, value) VALUES (?, ?, ?, ?)
         ON CONFLICT(account, period, name) DO UPDATE SET value = value + excluded.value`,
      )
      .run(account, period, name, Math.round(amount));
  }

  /**
   * Forgets what is no longer needed: users' counters of months and days that
   * are over, phones that deleted their data last month or have not been seen
   * for a year, and the numbers of calls the phone service has long deleted
   * itself. The totals of everybody together stay; they name nobody.
   * `shutOut`: whoever may not come back. Of them, too, everything goes but
   * the random number, or the same phone would simply be let in as a new one.
   */
  forgetTheOld(now = new Date(), shutOut: (accountId: string) => boolean = () => false): void {
    if (this.closed) return;
    const today = dayOf(now);
    const month = monthOf(now);
    const yearAgo = dayOf(new Date(now.getTime() - 365 * DAY_MS));
    const monthAgo = dayOf(new Date(now.getTime() - 31 * DAY_MS));

    const gone = this.db
      .prepare('SELECT id FROM accounts WHERE seen_on < ? OR (wiped = 1 AND seen_on < ?)')
      .all(yearAgo, `${month}-01`) as unknown as { id: string }[];
    for (const { id } of gone) {
      this.allOrNothing(() => {
        this.wipeRows(id);
        this.db.prepare('DELETE FROM counters WHERE account = ?').run(id);
        if (!shutOut(id)) this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
      });
    }
    // "2026-12" is a month, "2026-12-25" a day: both sort by time.
    this.db
      .prepare(
        `DELETE FROM counters
         WHERE account != '' AND ((length(period) = 7 AND period < ?) OR (length(period) = 10 AND period < ?))`,
      )
      .run(month, today);
    this.db
      .prepare("DELETE FROM counters WHERE account = '' AND length(period) = 10 AND period < ?")
      .run(monthAgo);
    this.db.prepare('DELETE FROM deleted_calls WHERE deleted_on < ?').run(monthAgo);
  }

  // MARK: People who do not want to be called

  /**
   * Somebody does not want to be called from here again. Kept: their number
   * and the day, and not who had them called. Holds for everybody who uses
   * this server, and is not touched by anything a user deletes.
   */
  refuseCallsTo(number: string, now = new Date()): void {
    if (this.closed) return;
    this.db
      .prepare('INSERT OR IGNORE INTO do_not_call (number, since) VALUES (?, ?)')
      .run(number, dayOf(now));
  }

  refusesCalls(number: string): boolean {
    if (this.closed) return false;
    return this.db.prepare('SELECT 1 AS found FROM do_not_call WHERE number = ?').get(number) !== undefined;
  }

  /** They have changed their mind. Whether they were on the list at all. */
  allowCallsTo(number: string): boolean {
    if (this.closed) return false;
    return this.db.prepare('DELETE FROM do_not_call WHERE number = ?').run(number).changes > 0;
  }

  // MARK: A copy

  /**
   * Writes everything into a second file, complete in itself. The backup of a
   * hosting service copies the files of a running server as they lie there,
   * and may catch the database in the middle of a change; it finds this one
   * whole. There is one copy only: the next one takes its place, and what has
   * been deleted here is gone from there, too.
   */
  writeCopy(path: string): void {
    if (this.closed) return;
    const unfinished = `${path}.new`;
    rmSync(unfinished, { force: true });
    const { size } = this.db
      .prepare('SELECT page_count * page_size AS size FROM pragma_page_count, pragma_page_size')
      .get() as { size: number };
    const fits = () => roomAt(dirname(path)) > size + ROOM_TO_WORK;
    // The old one gives its room to the new one. It holds what has been deleted since, anyway.
    if (!fits()) rmSync(path, { force: true });
    if (!fits()) throw new Error('there is not enough room for it');
    try {
      this.db.prepare('VACUUM INTO ?').run(unfinished);
      renameSync(unfinished, path);
    } catch (error) {
      rmSync(unfinished, { force: true });
      throw error;
    }
  }

  // MARK: Settings

  getSetting(key: string): string | undefined {
    if (this.closed) return undefined;
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    if (this.closed) return;
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  /** Reads a setting, creating and storing it the first time it is asked for. */
  settingOrCreate(key: string, create: () => string): string {
    const existing = this.getSetting(key);
    if (existing) return existing;
    const value = create();
    this.setSetting(key, value);
    return value;
  }

  // MARK: Profiles

  getProfile(deviceId: string): Profile | undefined {
    if (this.closed) return undefined;
    const row = this.db.prepare('SELECT * FROM profiles WHERE device_id = ?').get(deviceId) as
      | Row
      | undefined;
    return row ? rowToProfile(row) : undefined;
  }

  saveProfile(
    profile: Omit<Profile, 'updatedAt' | 'answerCallsReal'> & { answerCallsReal?: boolean },
  ): Profile {
    const saved: Profile = {
      ...profile,
      answerCallsReal: profile.answerCalls && (profile.answerCallsReal ?? false),
      updatedAt: new Date().toISOString(),
    };
    if (this.closed) return saved;
    this.unwipe(saved.deviceId);
    this.db
      .prepare(
        `INSERT INTO profiles
           (device_id, name, language, call_language, answer_calls, answer_calls_real, answer_note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(device_id) DO UPDATE SET
           name = excluded.name,
           language = excluded.language,
           call_language = excluded.call_language,
           answer_calls = excluded.answer_calls,
           answer_calls_real = excluded.answer_calls_real,
           answer_note = excluded.answer_note,
           updated_at = excluded.updated_at`,
      )
      .run(
        saved.deviceId,
        saved.name,
        saved.language,
        saved.callLanguage,
        saved.answerCalls ? 1 : 0,
        saved.answerCallsReal ? 1 : 0,
        saved.answerNote,
        saved.updatedAt,
      );
    // One phone number, one person whose calls are answered: whoever switches
    // answering on takes it over. Otherwise two phones would both show "on"
    // while the notes go to only one of them.
    if (saved.answerCalls) {
      this.db
        .prepare(
          'UPDATE profiles SET answer_calls = 0, answer_calls_real = 0 WHERE device_id != ? AND answer_calls = 1',
        )
        .run(saved.deviceId);
    }
    return saved;
  }

  /**
   * Who an answered call belongs to: the profile that has answering switched
   * on (there is at most one), or failing that the most recently saved one —
   * a call can still be reported after its owner has switched answering off.
   */
  inboundOwner(): Profile | undefined {
    if (this.closed) return undefined;
    const row = this.db
      .prepare('SELECT * FROM profiles ORDER BY answer_calls DESC, updated_at DESC LIMIT 1')
      .get() as Row | undefined;
    return row ? rowToProfile(row) : undefined;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
