/**
 * Delta sync.
 *
 * The contract is deliberately small, because two phones that are often offline
 * (a supermarket basement, a plane, a Turkish holiday on roaming) need something
 * that recovers on its own rather than something clever:
 *
 *   pull(since)  → every row whose rev is greater than `since`, plus the new
 *                  high-water mark. Clients store that mark and pass it back.
 *   push(rows)   → last-writer-wins per row, by the `updatedAt` stamped on the
 *                  device that made the edit. Rows the server already has a
 *                  newer copy of come back in `stale` so the client can drop
 *                  its local version. A row that says which version it is
 *                  `basedOn` replaces no other: it comes back in `conflicts`
 *                  and the client puts both together. Notes are sent that way.
 *
 * Deletes are tombstones, never real DELETEs, so "Ada removed the milk" reaches
 * the other phone instead of the item quietly reappearing on the next pull. A
 * tombstone holds only the news that the record is gone, not what it said.
 */

import { textLimit } from '../../shared/src/limits.js';
import { ENTITY_KINDS, type EntityKind } from '../../shared/src/types.js';
import { documentFor } from '../../shared/src/search.js';
import type { Db, SqlValue } from './database.js';
import { ENTITY_SPECS, ValidationError, fromRow, toColumns } from './entities.js';
import type { SearchIndex } from './search.js';

export interface PullResult {
  rev: number;
  serverTime: number;
  /** There was more than fits in one answer; pull again from `rev`. */
  more: boolean;
  /** For a phone that has seen what is lost: how far the backup went that was put back. */
  backupRev?: number;
  changes: Partial<Record<EntityKind, Record<string, unknown>[]>>;
}

export interface PushResult {
  rev: number;
  serverTime: number;
  applied: Partial<Record<EntityKind, string[]>>;
  stale: Partial<Record<EntityKind, string[]>>;
  conflicts: Partial<Record<EntityKind, string[]>>;
  errors: { kind: EntityKind; id: string | null; message: string }[];
}

/** Rows returned by a single pull, so one supermarket trip can't blow up memory. */
const MAX_PULL_ROWS = 5000;
/** Rows accepted in a single push. */
const MAX_PUSH_ROWS = 2000;

/** More revisions than one phone is ever ahead of another. */
const AHEAD = 1_000_000;
/** Whatever says it is further than that is no phone. */
const MOST_REVS = Number.MAX_SAFE_INTEGER / 2;

const DAY = 24 * 3600_000;
/** No phone's clock is as wrong as that. */
const FAR_AHEAD = Date.UTC(2100, 0);

const IN_A_LEDGER = ['tripMembers', 'expenses', 'settlements'] as const;

/** The column that says which ledger a record belongs to, for the kinds that do. */
const LEDGER_OF: Partial<Record<EntityKind, string>> = {
  trips: 'id',
  tripMembers: 'trip_id',
  expenses: 'trip_id',
  settlements: 'trip_id',
};

/**
 * What a row counts for in an answer, in SQL: one, and one more for every
 * thousand characters in it. A thousand to-dos are a small answer, a thousand
 * long notes would be more than a server has memory for.
 */
const WEIGHTS = Object.fromEntries(
  ENTITY_KINDS.map((kind) => {
    const long = Object.entries(ENTITY_SPECS[kind].fields).filter(
      ([name, { type }]) => type === 'list' || (textLimit(kind, name) ?? 0) > 1000,
    );
    return [kind, ['1', ...long.map(([, { column }]) => `ifnull(length(${column}), 0) / 1000`)].join(' + ')];
  }),
) as Record<EntityKind, string>;

type ParsedRow = ReturnType<typeof toColumns>;

export interface SyncOptions {
  maxPullRows?: number;
  maxPushRows?: number;
  /** Only given on a host that keeps an index; the phones search their own copy. */
  search?: SearchIndex;
  /** Whether there is no more room for anything new. What is there can still be deleted. */
  isFull?: () => boolean;
}

export class SyncEngine {
  private readonly search: SearchIndex | null;
  private readonly maxPullRows: number;
  private readonly maxPushRows: number;
  private readonly isFull: () => boolean;
  /** The revision each space had when this server began to write in it. */
  private readonly firstRevs = new Map<string, number>();

  constructor(
    private readonly db: Db,
    options: SyncOptions = {},
  ) {
    this.search = options.search ?? null;
    this.maxPullRows = options.maxPullRows ?? MAX_PULL_ROWS;
    this.maxPushRows = options.maxPushRows ?? MAX_PUSH_ROWS;
    this.isFull = options.isFull ?? (() => false);
  }

  /**
   * Keep the search index in step with a row that was just written.
   *
   * Reads the stored row back rather than trusting the request body, so a
   * partial update (client omitted a field that has a fallback) still indexes
   * what is actually in the database.
   */
  private reindex(spaceId: string, kind: EntityKind, id: string, deleted: boolean): void {
    if (!this.search) return;
    if (deleted) {
      this.search.remove(id);
      return;
    }
    const spec = ENTITY_SPECS[kind];
    const stored = this.db.prepare(`SELECT * FROM ${spec.table} WHERE id = ?`).get(id);
    if (!stored) return;

    const doc = documentFor(kind, fromRow(spec, stored));
    if (!doc) return;
    this.search.upsert({ ...doc, entityId: id, spaceId });
  }

  /**
   * Rebuild the whole search index from the entity tables.
   *
   * Only needed after a schema change forces the FTS table to be recreated:
   * the index is derived data, so it is cheaper to throw away and rebuild than
   * to migrate. Runs across every space, since the index is shared.
   */
  reindexAll(): number {
    if (!this.search) return 0;
    let indexed = 0;
    for (const kind of ENTITY_KINDS) {
      const spec = ENTITY_SPECS[kind];
      const rows = this.db.prepare(`SELECT * FROM ${spec.table} WHERE deleted = 0`).all();

      for (const stored of rows) {
        const doc = documentFor(kind, fromRow(spec, stored));
        if (!doc) continue;
        this.search.upsert({
          ...doc,
          entityId: String(stored.id),
          spaceId: String(stored.space_id),
        });
        indexed++;
      }
    }
    return indexed;
  }

  /** Current revision of a space. Clients treat it as an opaque cursor. */
  currentRev(spaceId: string): number {
    const row = this.db.prepare('SELECT rev FROM spaces WHERE id = ?').get(spaceId) as
      | { rev: number }
      | undefined;
    return row?.rev ?? 0;
  }

  /**
   * Reserve the next revision number for a space.
   *
   * Must run inside the same transaction as the writes that use it, so a
   * concurrent push can never hand out the same number twice.
   */
  private nextRev(spaceId: string): number {
    if (!this.firstRevs.has(spaceId)) this.firstRevs.set(spaceId, this.currentRev(spaceId));
    this.db.prepare('UPDATE spaces SET rev = rev + 1 WHERE id = ?').run(spaceId);
    return this.currentRev(spaceId);
  }

  /**
   * Move the revision on without writing a row.
   *
   * For news that is not a record: somebody joined, left, or changed a name. A
   * pull carries the member list, so all the other phones need is a reason to
   * make one.
   */
  touch(spaceId: string): number {
    return this.db.transaction(() => this.nextRev(spaceId));
  }

  /**
   * Between which revisions everything is lost, because the database was put
   * back from a backup. Null as long as there is no sign of that.
   *
   * What gives it away is a phone that has seen more than there is. From then
   * on the count goes on from where no phone has been, so that all the others
   * can be told as well, however little they are ahead. If it happens again, a
   * phone may not have heard of the first time yet, so that part stays in it.
   */
  private lostPart(spaceId: string, since: number): { from: number; to: number } | null {
    const space = this.db.prepare('SELECT rev, lost_from, lost_to FROM spaces WHERE id = ?').get(spaceId);
    if (!space) return null;
    const rev = Number(space.rev);
    const known = space.lost_to === null ? null : { from: Number(space.lost_from), to: Number(space.lost_to) };
    if (since <= rev || since > MOST_REVS) return known;

    const from = Math.min(known?.from ?? rev, this.firstRevs.get(spaceId) ?? rev);
    const to = since + AHEAD;
    this.db.prepare('UPDATE spaces SET rev = ?, lost_from = ?, lost_to = ? WHERE id = ?').run(to, from, to, spaceId);
    return { from, to };
  }

  /**
   * The whole database was put back from a backup, says whoever has done it.
   * Then nobody has to find out, and no phone is overlooked that has seen only
   * as much as others have written since.
   */
  putBack(): void {
    this.db
      .prepare('UPDATE spaces SET lost_from = COALESCE(lost_from, rev), lost_to = rev + ?, rev = rev + ?')
      .run(AHEAD, AHEAD);
  }

  /**
   * Everything that changed after `since`, up to a row budget.
   *
   * The returned `rev` is the cursor the client should send next time, and it
   * always lands on a revision boundary: a client must never be told "you are
   * up to date through rev N" when only half of rev N was delivered.
   *
   * A phone that has sent something since it last asked has `heard` of a later
   * revision than that. If just that one is lost, it has to be told as well.
   */
  pull(spaceId: string, since: number, kinds: readonly EntityKind[] = ENTITY_KINDS, heard = since): PullResult {
    const lost = this.lostPart(spaceId, Math.max(since, heard));
    const isLost = (at: number): boolean => lost !== null && at > lost.from && at < lost.to;
    if (lost && (isLost(since) || isLost(heard))) {
      return { rev: lost.from, serverTime: Date.now(), more: true, changes: {}, backupRev: lost.from };
    }

    const rev = this.currentRev(spaceId);
    let through = this.endOfPage(spaceId, since, kinds) ?? rev;
    if (lost && isLost(through)) through = lost.to;

    const changes: PullResult['changes'] = {};
    for (const kind of kinds) {
      const spec = ENTITY_SPECS[kind];
      const rows = this.db
        .prepare(`SELECT * FROM ${spec.table} WHERE space_id = ? AND rev > ? AND rev <= ? ORDER BY rev`)
        .all(spaceId, since, through);
      if (rows.length > 0) changes[kind] = rows.map((row) => fromRow(spec, row));
    }
    return { rev: through, serverTime: Date.now(), more: through < rev, changes };
  }

  /**
   * The last revision that fits into one answer, or null if everything does.
   *
   * Settled for all kinds together before any of them is read, because the
   * cursor speaks for all of them. Cutting each kind off where the room ends
   * would send the first ones again and again, while the others crawl along
   * behind them one edit at a time.
   */
  private endOfPage(spaceId: string, since: number, kinds: readonly EntityKind[]): number | null {
    const rows = kinds
      .flatMap((kind) =>
        this.db
          .prepare(
            `SELECT rev, ${WEIGHTS[kind]} AS weight FROM ${ENTITY_SPECS[kind].table}
             WHERE space_id = ? AND rev > ? ORDER BY rev LIMIT ?`,
          )
          .all(spaceId, since, this.maxPullRows + 1),
      )
      .map((row) => ({ rev: Number(row.rev), weight: Number(row.weight) }))
      .sort((a, b) => a.rev - b.rev);

    let room = this.maxPullRows;
    const tooMuch = rows.find(({ weight }) => (room -= weight) < 0);
    if (!tooMuch) return null;
    // A single revision can be bigger than a page: a WhatsApp import writes
    // every message at one. It is sent whole, or the phone would ask for the
    // same thing for ever.
    return Math.max(tooMuch.rev - 1, rows[0]!.rev);
  }

  /** Which project a stored row belongs to and when it was last edited, if there is one. */
  private stored(
    kind: EntityKind,
    id: string,
  ): { space_id: string; updated_at: number; deleted: number } | undefined {
    return this.db
      .prepare(`SELECT space_id, updated_at, deleted FROM ${ENTITY_SPECS[kind].table} WHERE id = ?`)
      .get(id) as { space_id: string; updated_at: number; deleted: number } | undefined;
  }

  /** Write one row. The caller has checked that the id is this space's to write. */
  private write(spaceId: string, kind: EntityKind, row: ParsedRow, rev: number, createdBy: string): void {
    const spec = ENTITY_SPECS[kind];
    const columns = ['id', 'space_id', 'rev', 'updated_at', 'deleted', 'created_by'];
    const values: SqlValue[] = [row.id, spaceId, rev, row.updatedAt, row.deleted, createdBy];
    for (const [column, value] of Object.entries(row.values)) {
      columns.push(column);
      values.push(value as SqlValue);
    }

    const placeholders = columns.map(() => '?').join(', ');
    // The original author keeps credit for the row, and a row never changes hands.
    const updates = columns
      .filter((c) => c !== 'id' && c !== 'space_id' && c !== 'created_by')
      .map((c) => `${c} = excluded.${c}`);
    // But it is not only theirs any more; see `withdraw`.
    updates.push('changed_by_others = changed_by_others OR created_by <> excluded.created_by');

    this.db
      .prepare(
        `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES (${placeholders})
         ON CONFLICT(id) DO UPDATE SET ${updates.join(', ')}`,
      )
      .run(...values);

    this.reindex(spaceId, kind, row.id, row.deleted === 1);
  }

  /** Delete a row on the server's own behalf, whatever any phone still has to say about it. */
  private bury(
    spaceId: string,
    kind: EntityKind,
    row: { id: string; updated_at: number },
    rev: number,
    userId: string,
  ): void {
    // Later than the last edit even if that phone's clock ran fast, or its next
    // push would bring the record back.
    const updatedAt = Math.max(Date.now(), row.updated_at + 1);
    this.write(spaceId, kind, toColumns(ENTITY_SPECS[kind], { id: row.id, updatedAt, deleted: true }), rev, userId);
  }

  /**
   * Whether this very row is here already, sent again because no answer came.
   * Its date is not enough to tell: two people can type in the same moment.
   */
  private isStored(kind: EntityKind, { id, updatedAt, values }: ParsedRow): boolean {
    const row = this.db.prepare(`SELECT * FROM ${ENTITY_SPECS[kind].table} WHERE id = ?`).get(id);
    return (
      row?.updated_at === updatedAt && Object.entries(values).every(([column, value]) => row[column] === value)
    );
  }

  /**
   * Everything in a ledger goes with it.
   *
   * The phone that deletes one says so for all it knows to be in there. What
   * somebody else has just added is not among that, and would be left behind
   * where nobody can see it, let alone delete it.
   */
  private emptyLedger(spaceId: string, ledger: string, rev: number, userId: string): void {
    for (const kind of IN_A_LEDGER) {
      const rows = this.db
        .prepare(
          `SELECT id, updated_at FROM ${ENTITY_SPECS[kind].table}
           WHERE space_id = ? AND trip_id = ? AND deleted = 0`,
        )
        .all(spaceId, ledger) as { id: string; updated_at: number }[];
      for (const row of rows) this.bury(spaceId, kind, row, rev, userId);
    }
  }

  private isDeletedLedger(spaceId: string, id: unknown): boolean {
    const found = this.db
      .prepare('SELECT 1 FROM trips WHERE id = ? AND space_id = ? AND deleted = 1')
      .get(String(id), spaceId);
    return found !== undefined;
  }

  /**
   * Apply a batch of client changes.
   *
   * The whole batch runs in one transaction: either the phone's edits all land
   * with a single new revision, or none of them do and the client retries.
   */
  push(
    spaceId: string,
    userId: string,
    incoming: Partial<Record<EntityKind, unknown[]>>,
  ): PushResult {
    const applied: PushResult['applied'] = {};
    const stale: PushResult['stale'] = {};
    const conflicts: PushResult['conflicts'] = {};
    const errors: PushResult['errors'] = [];

    let total = 0;
    for (const kind of ENTITY_KINDS) {
      const rows = incoming[kind] ?? [];
      if (!Array.isArray(rows)) throw new ValidationError(`"${kind}" must be a list`);
      total += rows.length;
    }
    if (total > this.maxPushRows) {
      throw new ValidationError(`push contains ${total} rows, the limit is ${this.maxPushRows}`);
    }

    return this.db.transaction(() => {
      // Claimed at the end, and only if something was written: a revision with
      // nothing in it would make every other phone pull for no news.
      const rev = this.currentRev(spaceId) + 1;
      const isFull = this.isFull();

      for (const kind of ENTITY_KINDS) {
        const appliedIds: string[] = [];
        const staleIds: string[] = [];
        const conflictIds: string[] = [];

        for (const raw of incoming[kind] ?? []) {
          let parsed: ParsedRow;
          try {
            parsed = toColumns(ENTITY_SPECS[kind], raw);
          } catch (error) {
            const id =
              typeof raw === 'object' && raw !== null && typeof (raw as { id?: unknown }).id === 'string'
                ? (raw as { id: string }).id
                : null;
            errors.push({
              kind,
              id,
              message: error instanceof Error ? error.message : 'invalid record',
            });
            continue;
          }

          const existing = this.stored(kind, parsed.id);
          if (existing && existing.space_id !== spaceId) {
            errors.push({ kind, id: parsed.id, message: 'id belongs to another space' });
            continue;
          }

          // Phones date an edit later than what it replaces, however far ahead
          // that is. So there has to be room left after every date.
          if (parsed.updatedAt > Math.max(FAR_AHEAD, (existing?.updated_at ?? 0) + DAY)) {
            errors.push({ kind, id: parsed.id, message: '"updatedAt" is too far in the future' });
            continue;
          }

          const { basedOn } = raw as { basedOn?: unknown };
          const isAnother = existing && !(existing.deleted && parsed.deleted) && basedOn !== existing.updated_at;
          if (basedOn !== undefined && isAnother && !this.isStored(kind, parsed)) {
            conflictIds.push(parsed.id);
            continue;
          }

          // Last-writer-wins. Equal timestamps keep the stored row, which makes a
          // retried push a no-op instead of a pointless revision bump.
          if (existing && existing.updated_at >= parsed.updatedAt) {
            staleIds.push(parsed.id);
            continue;
          }

          if (isFull && !parsed.deleted) {
            errors.push({ kind, id: parsed.id, message: 'there is no more room in this project' });
            continue;
          }

          if (!parsed.deleted && LEDGER_OF[kind] && this.isDeletedLedger(spaceId, parsed.values.trip_id ?? parsed.id)) {
            errors.push({ kind, id: parsed.id, message: 'somebody has deleted the ledger it was for' });
            continue;
          }

          this.write(spaceId, kind, parsed, rev, userId);
          if (kind === 'trips' && parsed.deleted) this.emptyLedger(spaceId, parsed.id, rev, userId);
          appliedIds.push(parsed.id);
        }

        if (appliedIds.length) applied[kind] = appliedIds;
        if (staleIds.length) stale[kind] = staleIds;
        if (conflictIds.length) conflicts[kind] = conflictIds;
      }

      const anyApplied = Object.keys(applied).length > 0;
      return {
        rev: anyApplied ? this.nextRev(spaceId) : rev - 1,
        serverTime: Date.now(),
        applied,
        stale,
        conflicts,
        errors,
      };
    });
  }

  /**
   * Write rows on the server's own behalf (a WhatsApp import, a completed
   * shopping run). Same revision semantics as a push, without the LWW check —
   * the caller has already decided these rows are authoritative.
   */
  writeRows(
    spaceId: string,
    userId: string,
    kind: EntityKind,
    rows: unknown[],
  ): { rev: number; count: number } {
    if (rows.length === 0) return { rev: this.currentRev(spaceId), count: 0 };

    return this.db.transaction(() => {
      const rev = this.nextRev(spaceId);
      for (const raw of rows) {
        const parsed = toColumns(ENTITY_SPECS[kind], raw);
        const existing = this.stored(kind, parsed.id);
        if (existing && existing.space_id !== spaceId) {
          throw new ValidationError(`"${parsed.id}" belongs to another space`);
        }
        this.write(spaceId, kind, parsed, rev, userId);
      }
      return { rev, count: rows.length };
    });
  }

  /**
   * Take back what one member put into a project.
   *
   * Always their busy times, which were read out of a private calendar and have
   * no business staying once they have left. Everything else they added goes as
   * well when `everything` is set, except for what has become the others' too:
   * records somebody else has changed, and ledgers somebody else has had a part
   * in. Those stay complete, or nobody could see any more who owes whom. These
   * are tombstones like any other delete, so the other phones drop the records
   * too.
   */
  withdraw(spaceId: string, userId: string, everything: boolean): { rev: number; count: number } {
    return this.db.transaction(() => {
      const shared = everything ? this.ledgersSharedBy(spaceId, userId) : null;
      let rev: number | null = null;
      let count = 0;

      for (const kind of ENTITY_KINDS) {
        const mine =
          kind === 'busyBlocks' ? 'owner_id = ?' : everything ? 'created_by = ? AND changed_by_others = 0' : null;
        if (!mine) continue;

        const rows = this.db
          .prepare(
            `SELECT id, updated_at, ${LEDGER_OF[kind] ?? 'NULL'} AS ledger FROM ${ENTITY_SPECS[kind].table}
             WHERE space_id = ? AND deleted = 0 AND ${mine}`,
          )
          .all(spaceId, userId) as { id: string; updated_at: number; ledger: string | null }[];

        for (const row of rows) {
          if (row.ledger !== null && shared?.has(row.ledger)) continue;
          rev ??= this.nextRev(spaceId);
          this.bury(spaceId, kind, row, rev, userId);
          count++;
        }
      }

      return { rev: rev ?? this.currentRev(spaceId), count };
    });
  }

  /** The ledgers that somebody else has added something to, or changed something in. */
  private ledgersSharedBy(spaceId: string, userId: string): Set<string> {
    const shared = (['trips', ...IN_A_LEDGER] as const).flatMap((kind) =>
      this.db
        .prepare(
          `SELECT DISTINCT ${LEDGER_OF[kind]} AS ledger FROM ${ENTITY_SPECS[kind].table}
           WHERE space_id = ? AND deleted = 0 AND (created_by <> ? OR changed_by_others = 1)`,
        )
        .all(spaceId, userId),
    );
    return new Set(shared.map((row) => String(row.ledger)));
  }
}
