/**
 * The entity registry.
 *
 * Each syncable table is described once — its columns, their types and whether
 * they may be null — and everything else (validation, row↔JSON conversion,
 * upserts, delta pulls) is generated from that description. Adding a new kind of
 * shared thing is a matter of adding one entry here plus a table in schema.ts.
 */

import { textLimit } from '../../shared/src/limits.js';
import type { EntityKind } from '../../shared/src/types.js';

export type FieldType = 'text' | 'int' | 'date' | 'real' | 'bool' | 'list';

export interface FieldSpec {
  /** snake_case database column. */
  column: string;
  type: FieldType;
  /** When false, a null or missing value is rejected. */
  nullable?: boolean;
  /** Used when the client omits the field entirely. */
  fallback?: unknown;
  /** Optional whitelist for enum-ish text columns. */
  oneOf?: readonly string[];
  /** For a list: an entry as it is stored, or undefined when it makes no sense. */
  entry?: (raw: unknown) => unknown;
}

export interface EntitySpec {
  kind: EntityKind;
  table: string;
  /** Keyed by the JSON property name the app uses. */
  fields: Record<string, FieldSpec>;
}

// Everything the phones calculate with is checked here. They trust what they
// get, so a single record that makes no sense could stop the app of everybody
// in the project, each time they open it.

/** Dates outside of this are somebody's mistake, or worse. */
const EARLIEST = Date.UTC(1900, 0);
const LATEST = Date.UTC(2200, 0);
const MOST_ENTRIES = 1000;

const isDate = (value: unknown): value is number =>
  typeof value === 'number' && value >= EARLIEST && value <= LATEST;
const isText = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most;
const isNumberIfAny = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'number' && Number.isFinite(value));

const tag = (raw: unknown) => (isText(raw, 200) ? raw : undefined);

/** One time that a chore was done. */
function completion(raw: unknown) {
  const { by, at } = Object(raw) as Record<string, unknown>;
  return isText(by, 64) && isDate(at) ? { by, at } : undefined;
}

/** What one person has to do with an expense. */
function split(raw: unknown) {
  const { memberId, weight, amountCents } = Object(raw) as Record<string, unknown>;
  return isText(memberId, 64) && isNumberIfAny(weight) && isNumberIfAny(amountCents)
    ? { memberId, weight, amountCents }
    : undefined;
}

export const ENTITY_SPECS: Record<EntityKind, EntitySpec> = {
  events: {
    kind: 'events',
    table: 'events',
    fields: {
      title: { column: 'title', type: 'text' },
      notes: { column: 'notes', type: 'text', nullable: true },
      location: { column: 'location', type: 'text', nullable: true },
      startsAt: { column: 'starts_at', type: 'date' },
      endsAt: { column: 'ends_at', type: 'date' },
      allDay: { column: 'all_day', type: 'bool', fallback: false },
      timezone: { column: 'timezone', type: 'text', nullable: true },
      reminderMinutes: { column: 'reminder_minutes', type: 'int', nullable: true },
      color: { column: 'color', type: 'text', nullable: true },
      calendarSet: { column: 'calendar_set', type: 'text', nullable: true },
    },
  },

  busyBlocks: {
    kind: 'busyBlocks',
    table: 'busy_blocks',
    fields: {
      ownerId: { column: 'owner_id', type: 'text' },
      startsAt: { column: 'starts_at', type: 'date' },
      endsAt: { column: 'ends_at', type: 'date' },
      allDay: { column: 'all_day', type: 'bool', fallback: false },
      label: { column: 'label', type: 'text', nullable: true },
      sourceCalendarId: { column: 'source_calendar_id', type: 'text', nullable: true },
      externalId: { column: 'external_id', type: 'text', nullable: true },
    },
  },

  notes: {
    kind: 'notes',
    table: 'notes',
    fields: {
      title: { column: 'title', type: 'text', fallback: '' },
      body: { column: 'body', type: 'text', fallback: '' },
      tags: { column: 'tags', type: 'list', fallback: [], entry: tag },
      pinned: { column: 'pinned', type: 'bool', fallback: false },
      exportedAt: { column: 'exported_at', type: 'date', nullable: true },
      linkedEventId: { column: 'linked_event_id', type: 'text', nullable: true },
    },
  },

  tasks: {
    kind: 'tasks',
    table: 'tasks',
    fields: {
      title: { column: 'title', type: 'text' },
      notes: { column: 'notes', type: 'text', nullable: true },
      dueAt: { column: 'due_at', type: 'date', nullable: true },
      deferAt: { column: 'defer_at', type: 'date', nullable: true },
      assigneeId: { column: 'assignee_id', type: 'text', nullable: true },
      done: { column: 'done', type: 'bool', fallback: false },
      doneAt: { column: 'done_at', type: 'date', nullable: true },
      doneBy: { column: 'done_by', type: 'text', nullable: true },
      category: { column: 'category', type: 'text', nullable: true },
      priority: { column: 'priority', type: 'int', fallback: 0 },
      position: { column: 'position', type: 'real', fallback: 0 },
    },
  },

  chores: {
    kind: 'chores',
    table: 'chores',
    fields: {
      title: { column: 'title', type: 'text' },
      everyDays: { column: 'every_days', type: 'int', fallback: 7 },
      nextDueAt: { column: 'next_due_at', type: 'date' },
      mode: { column: 'mode', type: 'text', fallback: 'rotate', oneOf: ['rotate', 'fixed', 'anyone'] },
      assigneeId: { column: 'assignee_id', type: 'text', nullable: true },
      effort: { column: 'effort', type: 'int', fallback: 1 },
      history: { column: 'history', type: 'list', fallback: [], entry: completion },
      paused: { column: 'paused', type: 'bool', fallback: false },
    },
  },

  shoppingItems: {
    kind: 'shoppingItems',
    table: 'shopping_items',
    fields: {
      name: { column: 'name', type: 'text' },
      quantity: { column: 'quantity', type: 'text', nullable: true },
      category: { column: 'category', type: 'text', nullable: true },
      store: { column: 'store', type: 'text', nullable: true },
      checked: { column: 'checked', type: 'bool', fallback: false },
      checkedBy: { column: 'checked_by', type: 'text', nullable: true },
      checkedAt: { column: 'checked_at', type: 'date', nullable: true },
      priceCents: { column: 'price_cents', type: 'int', nullable: true },
      note: { column: 'note', type: 'text', nullable: true },
      position: { column: 'position', type: 'real', fallback: 0 },
      runId: { column: 'run_id', type: 'text', nullable: true },
    },
  },

  links: {
    kind: 'links',
    table: 'links',
    fields: {
      url: { column: 'url', type: 'text' },
      title: { column: 'title', type: 'text', nullable: true },
      description: { column: 'description', type: 'text', nullable: true },
      imageUrl: { column: 'image_url', type: 'text', nullable: true },
      siteName: { column: 'site_name', type: 'text', nullable: true },
      tags: { column: 'tags', type: 'list', fallback: [], entry: tag },
      note: { column: 'note', type: 'text', nullable: true },
      archived: { column: 'archived', type: 'bool', fallback: false },
    },
  },

  archiveMessages: {
    kind: 'archiveMessages',
    table: 'archive_messages',
    fields: {
      chatName: { column: 'chat_name', type: 'text' },
      author: { column: 'author', type: 'text', nullable: true },
      sentAt: { column: 'sent_at', type: 'date' },
      body: { column: 'body', type: 'text', fallback: '' },
      kind: {
        column: 'kind',
        type: 'text',
        fallback: 'message',
        oneOf: ['message', 'system', 'media', 'deleted'],
      },
      mediaName: { column: 'media_name', type: 'text', nullable: true },
      source: {
        column: 'source',
        type: 'text',
        fallback: 'manual',
        oneOf: ['whatsapp-export', 'share', 'manual'],
      },
      importId: { column: 'import_id', type: 'text', nullable: true },
      starred: { column: 'starred', type: 'bool', fallback: false },
      tags: { column: 'tags', type: 'list', fallback: [], entry: tag },
    },
  },

  trips: {
    kind: 'trips',
    table: 'trips',
    fields: {
      name: { column: 'name', type: 'text' },
      currency: { column: 'currency', type: 'text', fallback: 'EUR' },
      startsAt: { column: 'starts_at', type: 'date', nullable: true },
      endsAt: { column: 'ends_at', type: 'date', nullable: true },
      notes: { column: 'notes', type: 'text', nullable: true },
      archived: { column: 'archived', type: 'bool', fallback: false },
    },
  },

  tripMembers: {
    kind: 'tripMembers',
    table: 'trip_members',
    fields: {
      tripId: { column: 'trip_id', type: 'text' },
      name: { column: 'name', type: 'text' },
      userId: { column: 'user_id', type: 'text', nullable: true },
      color: { column: 'color', type: 'text', nullable: true },
    },
  },

  expenses: {
    kind: 'expenses',
    table: 'expenses',
    fields: {
      tripId: { column: 'trip_id', type: 'text' },
      description: { column: 'description', type: 'text' },
      amountCents: { column: 'amount_cents', type: 'int' },
      currency: { column: 'currency', type: 'text', fallback: 'EUR' },
      rateToTrip: { column: 'rate_to_trip', type: 'real', fallback: 1 },
      paidBy: { column: 'paid_by', type: 'text' },
      spentAt: { column: 'spent_at', type: 'date' },
      category: { column: 'category', type: 'text', nullable: true },
      splitMode: {
        column: 'split_mode',
        type: 'text',
        fallback: 'equal',
        oneOf: ['equal', 'shares', 'exact', 'percent'],
      },
      splits: { column: 'splits', type: 'list', fallback: [], entry: split },
      note: { column: 'note', type: 'text', nullable: true },
    },
  },

  settlements: {
    kind: 'settlements',
    table: 'settlements',
    fields: {
      tripId: { column: 'trip_id', type: 'text' },
      fromMemberId: { column: 'from_member_id', type: 'text' },
      toMemberId: { column: 'to_member_id', type: 'text' },
      amountCents: { column: 'amount_cents', type: 'int' },
      settledAt: { column: 'settled_at', type: 'date' },
      note: { column: 'note', type: 'text', nullable: true },
    },
  },
};

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function coerceField(kind: EntityKind, name: string, spec: FieldSpec, raw: unknown): unknown {
  const value = raw === undefined ? spec.fallback : raw;

  if (value === null || value === undefined) {
    if (spec.nullable) return null;
    throw new ValidationError(`"${name}" is required`);
  }

  switch (spec.type) {
    case 'text': {
      if (typeof value !== 'string') throw new ValidationError(`"${name}" must be a string`);
      const most = textLimit(kind, name);
      if (most !== undefined && value.length > most) {
        throw new ValidationError(`"${name}" is longer than ${most} characters`);
      }
      if (spec.oneOf && !spec.oneOf.includes(value)) {
        throw new ValidationError(`"${name}" must be one of ${spec.oneOf.join(', ')}`);
      }
      return value;
    }
    case 'int': {
      const whole = typeof value === 'number' ? Math.trunc(value) : value;
      // Beyond that, what comes out of the database is not what went in.
      if (!Number.isSafeInteger(whole)) throw new ValidationError(`"${name}" must be a number, and not too big`);
      return whole;
    }
    case 'date': {
      if (!isDate(value)) throw new ValidationError(`"${name}" must be a date between 1900 and 2200`);
      return Math.trunc(value);
    }
    case 'real': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new ValidationError(`"${name}" must be a number`);
      }
      return value;
    }
    case 'bool':
      return value ? 1 : 0;
    case 'list': {
      if (!Array.isArray(value)) throw new ValidationError(`"${name}" must be a list`);
      if (value.length > MOST_ENTRIES) throw new ValidationError(`"${name}" has more than ${MOST_ENTRIES} entries`);
      const entries = value.map((raw) => spec.entry?.(raw));
      if (entries.includes(undefined)) throw new ValidationError(`"${name}" has an entry that makes no sense`);
      return JSON.stringify(entries);
    }
  }
}

export interface IncomingRow {
  id: string;
  updatedAt: number;
  deleted: boolean;
  createdBy?: string;
  [key: string]: unknown;
}

/** Validate one client-supplied record and turn it into database column values. */
export function toColumns(
  spec: EntitySpec,
  input: unknown,
): { id: string; updatedAt: number; deleted: number; values: Record<string, unknown> } {
  if (typeof input !== 'object' || input === null) {
    throw new ValidationError('record must be an object');
  }
  const row = input as IncomingRow;

  if (typeof row.id !== 'string' || !ID_RE.test(row.id)) {
    throw new ValidationError('"id" must be 1-64 characters of [A-Za-z0-9_-]');
  }
  const updatedAt = Math.trunc(row.updatedAt);
  if (!Number.isSafeInteger(updatedAt) || updatedAt < 0) {
    throw new ValidationError('"updatedAt" must be a timestamp in milliseconds');
  }

  const deleted = row.deleted ? 1 : 0;
  const values: Record<string, unknown> = {};

  // A tombstone is only the news that a record is gone. Whatever content came
  // with it is dropped on purpose: deleting a note should not leave its text
  // sitting on the server for ever.
  for (const [name, field] of Object.entries(spec.fields)) {
    values[field.column] = deleted ? emptyValue(field) : coerceField(spec.kind, name, field, row[name]);
  }

  return { id: row.id, updatedAt, deleted, values };
}

/**
 * What a tombstone stores in a column.
 *
 * Must return SQLite-compatible values — a raw `false` or `[]` from a field's
 * `fallback` cannot be bound as a parameter and would fail the whole push.
 */
function emptyValue(field: FieldSpec): unknown {
  if (field.nullable) return null;
  if (field.fallback !== undefined) {
    switch (field.type) {
      case 'bool':
        return field.fallback ? 1 : 0;
      case 'list':
        return JSON.stringify(field.fallback);
      default:
        return field.fallback;
    }
  }
  switch (field.type) {
    case 'text':
      return '';
    case 'int':
    case 'date':
    case 'real':
    case 'bool':
      return 0;
    case 'list':
      return '[]';
  }
}

/** Turn a database row back into the camelCase shape the app works with. */
export function fromRow(spec: EntitySpec, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: row.id,
    spaceId: row.space_id,
    rev: row.rev,
    updatedAt: row.updated_at,
    deleted: Boolean(row.deleted),
    createdBy: row.created_by,
  };

  for (const [name, field] of Object.entries(spec.fields)) {
    const value = row[field.column];
    switch (field.type) {
      case 'bool':
        out[name] = Boolean(value);
        break;
      case 'list':
        try {
          out[name] = value === null || value === undefined ? [] : JSON.parse(String(value));
        } catch {
          out[name] = [];
        }
        break;
      default:
        out[name] = value ?? null;
    }
  }

  return out;
}
