/**
 * What a phone's own calendar and reminders still need from Mandalina.
 *
 * A plan made in Mandalina is copied into the calendar app the person already uses,
 * and a to-do into Reminders. The copy is a real entry with an id of its own, so
 * somebody has to remember which entry belongs to which plan: without that,
 * editing a plan would leave a second entry behind instead of changing the
 * first.
 *
 * That bookkeeping belongs on the phone. The entry only exists there, it has to
 * work with no signal and with no server at all, and nobody else needs it.
 */

import { deviceOffset, sameDate } from './localTime.js';
import type { EventItem, TaskItem } from './types.js';

/** What the person has chosen for one project, on this phone. */
export interface CalendarSettings {
  /** The calendar its plans are copied into, or null to keep them in Mandalina. */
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

/**
 * What an entry says about the record it was made from. It can be known again
 * by that, whatever id it has.
 */
export interface Shown {
  title: string;
  /** When it begins, or is due. */
  at: number | null;
  /** When a plan ends. */
  until?: number;
  allDay?: boolean;
}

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
  /** How many minutes before the plan its alarm was asked for then. */
  alarm?: number | null;
  /** Put there by somebody else's phone, in a calendar that several people use. */
  foreign?: boolean;
  /** What it said then. */
  was?: Shown;
}

export interface CopyWork<T> {
  write: {
    record: T;
    existing: DeviceCopy | null;
    /** What to remember about the entry once it is written. */
    note: Omit<DeviceCopy, 'nativeId' | 'foreign' | 'was'>;
  }[];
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
  rules: {
    /** Whether it is worth copying, given that there is no entry yet. */
    wanted: (record: T) => boolean;
    /** Whether it is worth keeping an entry up to date. */
    followed?: (record: T) => boolean;
    alarm?: (record: T) => number | null;
  },
): CopyWork<T> {
  const live = new Set(records.filter((record) => !record.deleted).map((record) => record.id));
  const inPlace = new Map(copies.filter((copy) => copy.place === place).map((copy) => [copy.id, copy]));

  const write = records
    .filter((record) => !record.deleted)
    .map((record) => ({
      record,
      existing: inPlace.get(record.id) ?? null,
      note: {
        id: record.id,
        place,
        version: record.updatedAt,
        ...(rules.alarm ? { alarm: rules.alarm(record) } : {}),
      },
    }))
    .filter(({ record, existing, note }) => {
      if (!existing) return rules.wanted(record);
      const isCurrent = existing.version === note.version && existing.alarm === note.alarm;
      return !isCurrent && (rules.followed?.(record) ?? true);
    });

  const startingOver = new Set(write.filter(({ existing }) => !existing).map(({ record }) => record.id));
  return { write, remove: copies.filter((copy) => !live.has(copy.id) || startingOver.has(copy.id)) };
}

const WEEK_MS = 7 * 24 * 3600_000;

type AlarmChoice = Pick<CalendarSettings, 'defaultReminderMinutes'>;

/** How many minutes before a plan this person wants to hear about it. */
const alarmFor = (plan: Pick<EventItem, 'reminderMinutes'>, settings: AlarmChoice): number | null =>
  plan.reminderMinutes ?? settings.defaultReminderMinutes;

/**
 * Plans that have no entry yet or have changed since, soonest first. Entries
 * carry their alarm, so another choice of alarm counts as a change as well.
 *
 * Only looks a week back: nobody needs last year's dentist visit recreated on a
 * new phone.
 */
export function pendingCalendarWork(
  events: readonly EventItem[],
  copies: readonly DeviceCopy[],
  calendarId: string,
  settings: AlarmChoice,
  now = Date.now(),
): CopyWork<EventItem> {
  const recent = (event: EventItem): boolean => event.startsAt >= now - WEEK_MS;
  const work = pending(events, copies, calendarId, {
    wanted: recent,
    followed: recent,
    alarm: (event) => alarmFor(event, settings),
  });
  work.write.sort((a, b) => a.record.startsAt - b.record.startsAt);
  return work;
}

/**
 * To-dos whose reminder is missing or out of date.
 *
 * One that has not changed here is left alone, so a reminder ticked off in the
 * Reminders app is not quietly unticked again the next time Mandalina looks. And
 * nothing is gained by making a reminder for something already done.
 */
export function pendingReminderWork(
  tasks: readonly TaskItem[],
  copies: readonly DeviceCopy[],
  listId: string,
): CopyWork<TaskItem> {
  return pending(tasks, copies, listId, { wanted: (task) => !task.done });
}

// ---------------------------------------------------------------------------
// All-day plans
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 3600_000;

/** A plan as it is on this phone: a whole day is on the same date everywhere. */
export function planHere<T extends Pick<EventItem, 'startsAt' | 'endsAt' | 'allDay'>>(plan: T): T {
  if (!plan.allDay) return plan;
  const startsAt = sameDate(plan.startsAt, deviceOffset);
  const endsAt = sameDate(plan.endsAt, deviceOffset);
  return startsAt === plan.startsAt && endsAt === plan.endsAt ? plan : { ...plan, startsAt, endsAt };
}

export const shownOfPlan = ({ title, startsAt, endsAt, allDay }: EventItem): Shown => ({
  title,
  at: startsAt,
  until: endsAt,
  ...(allDay ? { allDay } : {}),
});

/** What was put on record while the clock was perhaps that of another place. */
export function shownHere(shown: Shown): Shown {
  if (!shown.allDay || shown.at === null || shown.until === undefined) return shown;
  return { ...shown, at: sameDate(shown.at, deviceOffset), until: sameDate(shown.until, deviceOffset) };
}

type Known = Pick<Shown, 'title' | 'at'>;

const MINUTE_MS = 60_000;
/** A to-do without an hour is one second past nine, and an app that shows no seconds may not keep them. */
const minuteOf = (at: number | null): number | null => at && Math.floor(at / MINUTE_MS);

/** Whether an entry says exactly this. */
export const says = (entry: Known, shown: Known): boolean =>
  entry.title === shown.title && minuteOf(entry.at) === minuteOf(shown.at);

/** Whether it still says half of it, as after somebody has moved or renamed it by hand. */
export const resembles = (entry: Known, shown: Known): boolean =>
  entry.title === shown.title || minuteOf(entry.at) === minuteOf(shown.at);

/** An iPhone cuts off whatever is more than four years from the beginning. */
const SPAN_MS = 3 * 365 * DAY_MS;

/** The times to ask a calendar about in order to find these, a day to spare on either side. */
export function spansOf(plans: readonly Shown[]): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = [];
  for (const { at, until } of [...plans].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) {
    if (at === null) continue;
    const to = (until ?? at) + DAY_MS;
    const last = spans.at(-1);
    if (last && to - last.from < SPAN_MS) last.to = Math.max(last.to, to);
    else spans.push({ from: at - DAY_MS, to });
  }
  return spans;
}

/** Midnight, in UTC, of the day it is on this phone at `at`. */
function utcMidnight(at: number): number {
  const local = new Date(at);
  return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
}

/**
 * When an entry begins and ends, the way the phone's calendar wants to hear it.
 *
 * In Mandalina a whole day runs from midnight to midnight. iOS counts the day an
 * entry ends on as part of it, so ending at the next midnight would add a day.
 * Android wants whole days in UTC, and cuts off anything else, which moves the
 * plan to the day before for everybody east of Greenwich.
 */
export function toNativeTimes(
  plan: Pick<EventItem, 'startsAt' | 'endsAt' | 'allDay'>,
  platform: 'ios' | 'android',
): { startsAt: number; endsAt: number } {
  const { startsAt, endsAt } = planHere(plan);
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
  const { startsAt, endsAt } = platform === 'ios' ? entry : planHere(entry);
  return { startsAt, endsAt };
}

/** Phones ring at nine for whole days: half an hour before midnight is no use to anyone. */
const NINE = 9 * 60;

/**
 * Minutes between the start of a plan and its alarm, or null for none.
 *
 * Android can only be told about alarms before the start, so there a whole day
 * only rings for those who want to know the day before.
 */
export function alarmOffset(
  plan: Pick<EventItem, 'allDay' | 'reminderMinutes'>,
  settings: AlarmChoice,
  platform: 'ios' | 'android',
): number | null {
  const minutes = alarmFor(plan, settings);
  if (minutes === null) return null;
  if (!plan.allDay) return -Math.abs(minutes);
  const offset = NINE - Math.floor(minutes / (24 * 60)) * 24 * 60;
  return platform === 'ios' || offset < 0 ? offset : null;
}
