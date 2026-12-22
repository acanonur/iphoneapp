/**
 * New plans and to-dos, complete, from the few things that were said about them.
 */

import { parseQuickAdd } from '../../../shared/src/datetime.js';
import { deviceOffset } from '../../../shared/src/localTime.js';
import { readDatedTodo } from '../../../shared/src/todos.js';
import type { EventItem, TaskItem } from '../../../shared/src/types.js';
import { newId } from '../util/id.js';

export type PlanDraft = Pick<EventItem, 'title' | 'startsAt' | 'endsAt' | 'allDay' | 'location'>;

/** Whether 12/9 is a day in December here, or one in September. */
const DATE_ORDER = /^\D*11/.test(new Date(2026, 10, 22).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' }))
  ? 'mdy'
  : 'dmy';

const readingAt = (now: number) => ({ now, utcOffsetMinutes: deviceOffset, dateOrder: DATE_ORDER }) as const;

/**
 * The plan in "dinner friday 8pm @ Trattoria", or null if there is nothing to
 * say when it would be.
 */
export function readPlan(text: string, now = Date.now()): PlanDraft | null {
  const { title, startsAt, endsAt, allDay, location } = parseQuickAdd(text, readingAt(now));
  if (startsAt === null) return null;
  return { title, startsAt, endsAt: endsAt ?? startsAt + 3600_000, allDay, location };
}

/** The to-do in "collect Mia friday 4pm @ Lindenstr. 12", or null if it says no day. */
export function readTodo(text: string, now = Date.now()): ReturnType<typeof readDatedTodo> {
  return readDatedTodo(text, readingAt(now));
}

export function newPlan(
  given: Pick<EventItem, 'title' | 'startsAt' | 'endsAt'> & Partial<EventItem>,
): Partial<EventItem> & { id: string } {
  return {
    id: newId('ev'),
    notes: null,
    location: null,
    allDay: false,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
    // Left to each phone: when to be reminded is a matter of taste, and what
    // one person likes should not ring in somebody else's pocket.
    reminderMinutes: null,
    color: null,
    calendarSet: null,
    ...given,
  };
}

export function newTodo(title: string, more: Partial<TaskItem> = {}): Partial<TaskItem> & { id: string } {
  return {
    id: newId('task'),
    title,
    notes: null,
    dueAt: null,
    deferAt: null,
    assigneeId: null,
    done: false,
    doneAt: null,
    doneBy: null,
    category: null,
    priority: 0,
    position: Date.now(),
    ...more,
  };
}

/** Tick a to-do off, or take the tick back. */
export function ticked(task: TaskItem, byUserId: string): Partial<TaskItem> & { id: string } {
  return {
    id: task.id,
    done: !task.done,
    doneAt: task.done ? null : Date.now(),
    doneBy: task.done ? null : byUserId,
  };
}
