/**
 * How much text each field of a record holds.
 *
 * The server refuses anything longer, so that a runaway paste cannot fill its
 * disk, and what it refuses never reaches the other phones. The phones keep to
 * the same numbers from the start: what one person sees is what everybody gets.
 */

import type { EntityKind } from './types.js';

/** A note, or a message out of a chat. */
const LONG = 100_000;
const ID = 64;

export const TEXT_LIMITS = {
  events: { title: 500, notes: LONG, location: 500, timezone: 100, color: 32, calendarSet: 100 },
  busyBlocks: { ownerId: ID, label: 500, sourceCalendarId: 300, externalId: 300 },
  notes: { title: 500, body: LONG, linkedEventId: ID },
  tasks: { title: 500, notes: LONG, assigneeId: ID, doneBy: ID, category: 100 },
  chores: { title: 500, assigneeId: ID },
  shoppingItems: { name: 300, quantity: 100, category: 100, store: 100, checkedBy: ID, note: 2000, runId: ID },
  links: { url: 4000, title: 500, description: 4000, imageUrl: 4000, siteName: 200, note: 4000 },
  archiveMessages: { chatName: 300, author: 200, body: LONG, mediaName: 500, importId: ID },
  trips: { name: 300, currency: 8, notes: LONG },
  tripMembers: { tripId: ID, name: 200, userId: ID, color: 32 },
  expenses: { tripId: ID, description: 500, currency: 8, paidBy: ID, category: 100, note: 4000 },
  settlements: { tripId: ID, fromMemberId: ID, toMemberId: ID, note: 4000 },
} as const satisfies Record<EntityKind, Record<string, number>>;

/** The longest `field` of a record may be, or undefined if it is not limited. */
export function textLimit(kind: EntityKind, field: string): number | undefined {
  return (TEXT_LIMITS[kind] as Record<string, number>)[field];
}

/** The beginning of a text that is too long, without half an emoji at the end. */
export function cutTo(text: string, most: number): string {
  return text.length > most ? text.slice(0, most).replace(/[\uD800-\uDBFF]$/, '') : text;
}

/** Cut short, an address leads nowhere. */
const ADDRESSES: readonly string[] = ['url', 'imageUrl'];

/** The same record, with whatever is too long cut short. */
export function withinLimits<T extends object>(kind: EntityKind, row: T): T {
  const fitting = { ...row } as Record<string, unknown>;
  for (const [field, most] of Object.entries(TEXT_LIMITS[kind])) {
    const text = fitting[field];
    if (typeof text === 'string' && !ADDRESSES.includes(field)) fitting[field] = cutTo(text, most);
  }
  return fitting as T;
}
