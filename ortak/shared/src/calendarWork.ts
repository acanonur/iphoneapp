/**
 * What a phone's own calendar and reminders still need from Hane.
 *
 * A plan made in Hane is copied into the calendar app the person already uses,
 * and a to-do into Reminders. The copy is a real entry with an id of its own, so
 * somebody has to remember which entry belongs to which plan: without that,
 * editing a plan would leave a second entry behind instead of changing the
 * first.
 *
 * That bookkeeping belongs on the phone. The entry only exists there, it has to
 * work with no signal and with no server at all, and nobody else needs it.
 */

import type { EventItem, TaskItem } from './types.js';

export interface CalendarSettings {
  /** Native calendar id chosen as the destination for plans. */
  calendarId: string | null;
  /** Whether new and changed plans are written automatically. */
  autoMirror: boolean;
  /** Minutes before the start for the alarm, or null for none. */
  defaultReminderMinutes: number | null;
  /**
   * Native calendars whose events are published as busy time, so the others in
   * a project can see when you are free. Empty means sharing nothing.
   */
  availabilityCalendarIds: string[];
  /**
   * Share event titles as well as times. Off by default — people need to know
   * *when* you are busy far more often than with what.
   */
  shareBusyTitles: boolean;
  /** Native reminders list that to-dos are copied into, on iOS. */
  reminderListId: string | null;
}

export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  calendarId: null,
  autoMirror: true,
  defaultReminderMinutes: 30,
  availabilityCalendarIds: [],
  shareBusyTitles: false,
  reminderListId: null,
};

/** An entry in the phone's calendar, or a reminder, made from a record. */
export interface DeviceCopy {
  /** The plan or to-do it was made from. */
  id: string;
  /** Native id of the entry, so later edits change it instead of adding one. */
  nativeId: string;
  /** The calendar or reminders list it was put in. */
  place: string;
  /** The record's `updatedAt` when it was last written. */
  version: number;
}

export interface CalendarWork {
  write: { event: EventItem; existing: DeviceCopy | null }[];
  remove: DeviceCopy[];
}

const WEEK_MS = 7 * 24 * 3600_000;

/**
 * Plans that have no entry yet or have changed since, soonest first, plus the
 * entries that should not be there any more: their plan is gone, or it is being
 * written into another calendar now.
 *
 * Only looks a week back: nobody needs last year's dentist visit recreated on a
 * new phone. `updatedAt` is the version because it changes with every edit, on
 * every phone, whether or not a server has seen the edit yet.
 */
export function pendingCalendarWork(
  events: readonly EventItem[],
  copies: readonly DeviceCopy[],
  options: { calendarId: string; now?: number; limit?: number },
): CalendarWork {
  const from = (options.now ?? Date.now()) - WEEK_MS;
  const limit = options.limit ?? 200;
  const live = new Set(events.filter((event) => !event.deleted).map((event) => event.id));
  const inPlace = new Map(
    copies.filter((copy) => copy.place === options.calendarId).map((copy) => [copy.id, copy]),
  );

  const write = events
    .filter(
      (event) =>
        !event.deleted && event.startsAt >= from && inPlace.get(event.id)?.version !== event.updatedAt,
    )
    .sort((a, b) => a.startsAt - b.startsAt)
    .slice(0, limit)
    .map((event) => ({ event, existing: inPlace.get(event.id) ?? null }));

  const startingOver = new Set(write.filter(({ existing }) => !existing).map(({ event }) => event.id));
  return { write, remove: copies.filter((copy) => !live.has(copy.id) || startingOver.has(copy.id)) };
}

/**
 * To-dos whose reminder is missing or out of date.
 *
 * One that has not changed here is left alone, so a reminder ticked off in the
 * Reminders app is not quietly unticked again the next time Hane looks.
 */
export function pendingReminderWork(
  tasks: readonly TaskItem[],
  copies: readonly DeviceCopy[],
): { task: TaskItem; existing: DeviceCopy | null }[] {
  const copyOf = new Map(copies.map((copy) => [copy.id, copy]));
  return tasks
    .map((task) => ({ task, existing: copyOf.get(task.id) ?? null }))
    .filter(({ task, existing }) => {
      if (task.deleted) return false;
      // Nothing is gained by making a reminder for something already done.
      return existing ? existing.version !== task.updatedAt : !task.done;
    });
}
