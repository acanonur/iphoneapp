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
 *                  its local version.
 *
 * Deletes are tombstones, never real DELETEs, so "Ada removed the milk" reaches
 * the other phone instead of the item quietly reappearing on the next pull. A
 * tombstone holds only the news that the record is gone, not what it said.
 */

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
  changes: Partial<Record<EntityKind, Record<string, unknown>[]>>;
}

export interface PushResult {
  rev: number;
  serverTime: number;
  applied: Partial<Record<EntityKind, string[]>>;
  stale: Partial<Record<EntityKind, string[]>>;
  errors: { kind: EntityKind; id: string | null; message: string }[];
}

/** Rows returned by a single pull, so one supermarket trip can't blow up memory. */
const MAX_PULL_ROWS = 5000;
/** Rows accepted in a single push. */
const MAX_PUSH_ROWS = 2000;

type ParsedRow = ReturnType<typeof toColumns>;

export class SyncEngine {
  private readonly search: SearchIndex | null;
  private readonly maxPullRows: number;

  /**
   * `search` is only given on a host that keeps an index; the phones search
   * their own copy. `maxPullRows` is injectable so tests can exercise the
   * paging path cheaply.
   */
  constructor(
    private readonly db: Db,
    options: { maxPullRows?: number; search?: SearchIndex } = {},
  ) {
    this.search = options.search ?? null;
    this.maxPullRows = options.maxPullRows ?? MAX_PULL_ROWS;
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
   * Everything that changed after `since`, up to a row budget.
   *
   * The returned `rev` is the cursor the client should send next time, and it
   * always lands on a revision boundary: a client must never be told "you are
   * up to date through rev N" when only half of rev N was delivered.
   */
  pull(spaceId: string, since: number, kinds: readonly EntityKind[] = ENTITY_KINDS): PullResult {
    const rev = this.currentRev(spaceId);
    const changes: PullResult['changes'] = {};
    let budget = this.maxPullRows;
    /** The highest revision this response fully covers, for every kind. */
    let deliveredThrough = rev;

    // Every kind is read, even once the budget is spent. The cursor speaks for
    // all of them, so a kind left out here would be skipped for good.
    for (const kind of kinds) {
      const spec = ENTITY_SPECS[kind];

      const rows = this.db
        .prepare(
          `SELECT * FROM ${spec.table}
           WHERE space_id = ? AND rev > ? AND rev <= ?
           ORDER BY rev ASC LIMIT ?`,
        )
        .all(spaceId, since, deliveredThrough, budget + 1);

      if (rows.length <= budget) {
        if (rows.length > 0) changes[kind] = rows.map((r) => fromRow(spec, r));
        budget -= rows.length;
        continue;
      }

      // Over budget. Cut at the revision boundary before the first row that
      // doesn't fit, so the cursor stays on a complete revision.
      const cut = Number(rows[budget]!.rev);
      const keep = rows.slice(0, budget).filter((r) => Number(r.rev) < cut);

      if (keep.length > 0) {
        changes[kind] = keep.map((r) => fromRow(spec, r));
        budget -= keep.length;
        deliveredThrough = cut - 1;
        continue;
      }

      // A single revision is larger than what is left of the budget — which is
      // exactly what a big WhatsApp import produces, since it writes every
      // message at one revision. Send that revision whole rather than truncate
      // it: an under-budget response here would leave the cursor where it was
      // and the client would ask for the same thing forever.
      const whole = this.db
        .prepare(`SELECT * FROM ${spec.table} WHERE space_id = ? AND rev = ? ORDER BY id`)
        .all(spaceId, cut);
      changes[kind] = whole.map((r) => fromRow(spec, r));
      budget = 0;
      deliveredThrough = cut;
    }

    return { rev: deliveredThrough, serverTime: Date.now(), more: deliveredThrough < rev, changes };
  }

  /** Who a stored row belongs to and when it was last edited, if there is one. */
  private stored(
    kind: EntityKind,
    id: string,
  ): { space_id: string; updated_at: number; created_by: string } | undefined {
    return this.db
      .prepare(`SELECT space_id, updated_at, created_by FROM ${ENTITY_SPECS[kind].table} WHERE id = ?`)
      .get(id) as { space_id: string; updated_at: number; created_by: string } | undefined;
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
      .map((c) => `${c} = excluded.${c}`)
      .join(', ');

    this.db
      .prepare(
        `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES (${placeholders})
         ON CONFLICT(id) DO UPDATE SET ${updates}`,
      )
      .run(...values);

    this.reindex(spaceId, kind, row.id, row.deleted === 1);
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
    const errors: PushResult['errors'] = [];

    let total = 0;
    for (const kind of ENTITY_KINDS) {
      const rows = incoming[kind] ?? [];
      if (!Array.isArray(rows)) throw new ValidationError(`"${kind}" must be a list`);
      total += rows.length;
    }
    if (total > MAX_PUSH_ROWS) {
      throw new ValidationError(`push contains ${total} rows, the limit is ${MAX_PUSH_ROWS}`);
    }

    return this.db.transaction(() => {
      // Claimed at the end, and only if something was written: a revision with
      // nothing in it would make every other phone pull for no news.
      const rev = this.currentRev(spaceId) + 1;

      for (const kind of ENTITY_KINDS) {
        const appliedIds: string[] = [];
        const staleIds: string[] = [];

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

          // Last-writer-wins. Equal timestamps keep the stored row, which makes a
          // retried push a no-op instead of a pointless revision bump.
          if (existing && existing.updated_at >= parsed.updatedAt) {
            staleIds.push(parsed.id);
            continue;
          }

          this.write(spaceId, kind, parsed, rev, userId);
          appliedIds.push(parsed.id);
        }

        if (appliedIds.length) applied[kind] = appliedIds;
        if (staleIds.length) stale[kind] = staleIds;
      }

      const anyApplied = Object.keys(applied).length > 0;
      return {
        rev: anyApplied ? this.nextRev(spaceId) : rev - 1,
        serverTime: Date.now(),
        applied,
        stale,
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
   * well when `everything` is set, except for a ledger that others have entered
   * something in: without it, nobody could see any more who owes whom. These
   * are tombstones like any other delete, so the other phones drop the records
   * too.
   */
  withdraw(spaceId: string, userId: string, everything: boolean): { rev: number; count: number } {
    return this.db.transaction(() => {
      const inUse = everything ? this.ledgersUsedByOthers(spaceId, userId) : null;
      const now = Date.now();
      let rev: number | null = null;
      let count = 0;

      for (const kind of ENTITY_KINDS) {
        const mine = kind === 'busyBlocks' ? 'owner_id' : everything ? 'created_by' : null;
        if (!mine) continue;

        const ledger = kind === 'trips' ? 'id' : kind === 'tripMembers' ? 'trip_id' : 'NULL';
        const rows = this.db
          .prepare(
            `SELECT id, updated_at, ${ledger} AS ledger FROM ${ENTITY_SPECS[kind].table}
             WHERE space_id = ? AND deleted = 0 AND ${mine} = ?`,
          )
          .all(spaceId, userId) as { id: string; updated_at: number; ledger: string | null }[];

        for (const row of rows) {
          if (row.ledger !== null && inUse?.has(row.ledger)) continue;
          rev ??= this.nextRev(spaceId);
          // Later than the last edit even if that phone's clock ran fast, or
          // its next push would bring the record back.
          const updatedAt = Math.max(now, row.updated_at + 1);
          const parsed = toColumns(ENTITY_SPECS[kind], { id: row.id, updatedAt, deleted: true });
          this.write(spaceId, kind, parsed, rev, userId);
          count++;
        }
      }

      return { rev: rev ?? this.currentRev(spaceId), count };
    });
  }

  private ledgersUsedByOthers(spaceId: string, userId: string): Set<string> {
    const entered = (['expenses', 'settlements'] as const).flatMap((kind) =>
      this.db
        .prepare(
          `SELECT DISTINCT trip_id FROM ${ENTITY_SPECS[kind].table}
           WHERE space_id = ? AND deleted = 0 AND created_by <> ?`,
        )
        .all(spaceId, userId),
    );
    return new Set(entered.map((row) => String(row.trip_id)));
  }
}
