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

/** What the person has chosen for one project, on this phone. */
export interface CalendarSettings {
  /** The calendar its plans are copied into, or null to keep them in Hane. */
  calendarId: string | null;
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
  /** The reminders list its to-dos are copied into, on iOS. */
  reminderListId: string | null;
}

export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  calendarId: null,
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

export interface CopyWork<T> {
  write: { record: T; existing: DeviceCopy | null }[];
  /**
   * Entries that should not be there any more: their record is gone, or is
   * being written to another place now.
   */
  remove: DeviceCopy[];
}

/**
 * Compare what there is with what has been copied into `place`.
 *
 * `updatedAt` is the version because it changes with every edit, on every
 * phone, whether or not a server has seen the edit yet.
 */
function pending<T extends EventItem | TaskItem>(
  records: readonly T[],
  copies: readonly DeviceCopy[],
  place: string,
  /** Whether it is worth copying, given that there is no entry yet. */
  wanted: (record: T) => boolean,
  /** Whether it is worth keeping an entry up to date. */
  followed: (record: T) => boolean = () => true,
): CopyWork<T> {
  const live = new Set(records.filter((record) => !record.deleted).map((record) => record.id));
  const inPlace = new Map(copies.filter((copy) => copy.place === place).map((copy) => [copy.id, copy]));

  const write = records
    .filter((record) => !record.deleted)
    .map((record) => ({ record, existing: inPlace.get(record.id) ?? null }))
    .filter(({ record, existing }) =>
      existing ? existing.version !== record.updatedAt && followed(record) : wanted(record),
    );

  const startingOver = new Set(write.filter(({ existing }) => !existing).map(({ record }) => record.id));
  return { write, remove: copies.filter((copy) => !live.has(copy.id) || startingOver.has(copy.id)) };
}

const WEEK_MS = 7 * 24 * 3600_000;

/**
 * Plans that have no entry yet or have changed since, soonest first.
 *
 * Only looks a week back: nobody needs last year's dentist visit recreated on a
 * new phone.
 */
export function pendingCalendarWork(
  events: readonly EventItem[],
  copies: readonly DeviceCopy[],
  calendarId: string,
  now = Date.now(),
): CopyWork<EventItem> {
  const recent = (event: EventItem): boolean => event.startsAt >= now - WEEK_MS;
  const work = pending(events, copies, calendarId, recent, recent);
  work.write.sort((a, b) => a.record.startsAt - b.record.startsAt);
  return work;
}

/**
 * To-dos whose reminder is missing or out of date.
 *
 * One that has not changed here is left alone, so a reminder ticked off in the
 * Reminders app is not quietly unticked again the next time Hane looks. And
 * nothing is gained by making a reminder for something already done.
 */
export function pendingReminderWork(
  tasks: readonly TaskItem[],
  copies: readonly DeviceCopy[],
  listId: string,
): CopyWork<TaskItem> {
  return pending(tasks, copies, listId, (task) => !task.done);
}

// ---------------------------------------------------------------------------
// All-day plans
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 3600_000;

/** Midnight, in UTC, of the day it is on this phone at `at`. */
function utcMidnight(at: number): number {
  const local = new Date(at);
  return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
}

/** Midnight on this phone of the day that starts at `at` in UTC. */
function localMidnight(at: number): number {
  const utc = new Date(at);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate()).getTime();
}

/**
 * When an entry begins and ends, the way the phone's calendar wants to hear it.
 *
 * In Hane a whole day runs from midnight to midnight. iOS counts the day an
 * entry ends on as part of it, so ending at the next midnight would add a day.
 * Android wants whole days in UTC, and cuts off anything else, which moves the
 * plan to the day before for everybody east of Greenwich.
 */
export function toNativeTimes(
  plan: Pick<EventItem, 'startsAt' | 'endsAt' | 'allDay'>,
  platform: 'ios' | 'android',
): { startsAt: number; endsAt: number } {
  const { startsAt, endsAt } = plan;
  if (!plan.allDay) return { startsAt, endsAt };
  if (platform === 'ios') return { startsAt, endsAt: Math.max(startsAt, endsAt - 1000) };

  const first = utcMidnight(startsAt);
  return { startsAt: first, endsAt: Math.max(first + DAY_MS, utcMidnight(endsAt)) };
}

/** The way back, for entries read out of the phone's calendar. */
export function fromNativeTimes(
  entry: { startsAt: number; endsAt: number; allDay: boolean },
  platform: 'ios' | 'android',
): { startsAt: number; endsAt: number } {
  const { startsAt, endsAt } = entry;
  if (!entry.allDay || platform === 'ios') return { startsAt, endsAt };
  return { startsAt: localMidnight(startsAt), endsAt: localMidnight(endsAt) };
}

/**
 * Minutes between the start of a plan and its alarm, or null for none.
 *
 * Half an hour before a whole day is half past eleven the night before, which
 * is no use to anyone. Nine in the morning is what phones use for whole days.
 * Android can only be told about alarms before the start.
 */
export function alarmOffset(
  plan: Pick<EventItem, 'allDay' | 'reminderMinutes'>,
  settings: Pick<CalendarSettings, 'defaultReminderMinutes'>,
  platform: 'ios' | 'android',
): number | null {
  const minutes = plan.reminderMinutes ?? settings.defaultReminderMinutes;
  if (minutes === null) return null;
  if (!plan.allDay) return -Math.abs(minutes);
  return platform === 'ios' ? 9 * 60 : null;
}
