/**
 * Which list a record is on.
 *
 * The search finds whatever was ever written down, while the lists let go of
 * what is over and what has been bought. So a result can only lead to a list
 * if it is still there.
 */

import { planHere } from './calendarWork.js';
import { bucketFor, type Bucket, type BucketOptions } from './planning.js';
import { liveShoppingItems } from './shopping.js';
import type { EntityKind, EventItem, ShoppingItem, TaskItem } from './types.js';

const HOUR = 3600_000;

export type Listed =
  | { list: 'calendar' | 'chores' | 'shopping' | 'links' }
  /** To-dos are on one of several lists. */
  | { list: 'todo'; view: Bucket };

/** Last night's dinner is still on the calendar in the morning. */
export function onCalendar(plan: Pick<EventItem, 'endsAt'>, now: number): boolean {
  return plan.endsAt >= now - 12 * HOUR;
}

/** The list that shows a record, or null if none does. */
export function listed(kind: EntityKind, record: object, options: BucketOptions & { now: number }): Listed | null {
  switch (kind) {
    case 'events':
      return onCalendar(planHere(record as EventItem), options.now) ? { list: 'calendar' } : null;
    case 'tasks':
      return { list: 'todo', view: bucketFor(record as TaskItem, options) };
    case 'chores':
      return { list: 'chores' };
    case 'shoppingItems':
      return liveShoppingItems([record as ShoppingItem]).length > 0 ? { list: 'shopping' } : null;
    case 'links':
      return { list: 'links' };
    default:
      return null;
  }
}
