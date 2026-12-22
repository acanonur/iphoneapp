/**
 * The phone's own calendar and reminders.
 *
 * This is the piece that makes "I write it in Hane, it appears in my calendar"
 * true for people on different platforms with different accounts. It works
 * because both systems have one calendar database that every account on the
 * phone feeds into:
 *
 *  - on iOS, EventKit lists iCloud (Apple Calendar), plus any Google, Outlook
 *    or Exchange account added in Settings → Calendar → Accounts
 *  - on Android, the Calendar Provider lists the Google accounts on the device
 *
 * So there is no signing in here and no Google API key. Everyone picks their own
 * calendar, and plans are written into it as real entries that travel onward
 * through their own accounts, to their Macs, watches and web calendars.
 *
 * What to write is worked out elsewhere (shared/src/deviceCopies.ts). This file
 * only knows how each system wants to be spoken to.
 */

import * as Calendar from 'expo-calendar';
import { Alert, Linking, Platform } from 'react-native';
import {
  alarmOffset,
  fromNativeTimes,
  toNativeTimes,
  type CalendarSettings,
} from '../../../shared/src/calendarWork.js';
import type { CopyTarget, PhoneCalendar } from '../../../shared/src/deviceCopies.js';
import type { EventItem, TaskItem } from '../../../shared/src/types.js';

const platform = Platform.OS === 'ios' ? 'ios' : 'android';

// ---------------------------------------------------------------------------
// Permission
// ---------------------------------------------------------------------------

/** Whether Hane may already use the calendar. Asks nobody. */
export async function mayUseCalendar(): Promise<boolean> {
  return (await Calendar.getCalendarPermissionsAsync()).granted;
}

/** Whether somebody has said no, or has taken it back in the phone's settings. */
async function isCalendarRefused(): Promise<boolean> {
  return (await Calendar.getCalendarPermissionsAsync()).status === Calendar.PermissionStatus.DENIED;
}

/** Ask to use the calendar. Only ever in answer to a tap. */
export async function askForCalendar(): Promise<boolean> {
  const { granted, canAskAgain } = await Calendar.requestCalendarPermissionsAsync();
  if (!granted && !canAskAgain) pointToSettings('calendar');
  return granted;
}

/** The same for Reminders. */
export async function askForReminders(): Promise<boolean> {
  const { granted, canAskAgain } = await Calendar.requestRemindersPermissionsAsync();
  if (!granted && !canAskAgain) pointToSettings('reminders');
  return granted;
}

/** Said no to once, a phone does not ask again. This is the only way back. */
function pointToSettings(what: 'calendar' | 'reminders'): void {
  Alert.alert(
    `Hane may not use your ${what}`,
    `You can allow it in your phone’s settings, under Hane.`,
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ],
  );
}

// ---------------------------------------------------------------------------
// Choosing a calendar
// ---------------------------------------------------------------------------

/** A calendar or reminders list, as it is offered to choose from. */
export interface Choice {
  id: string;
  title: string;
  /** "iCloud (Apple Calendar)", "Google (ada@example.com)", "On this phone", … */
  account: string;
  color: string;
  writable: boolean;
  /** Switched off in the calendar app, see `isHidden`. */
  hidden: boolean;
}

/**
 * What Hane remembers a calendar by.
 *
 * On iOS that is its id, which no other calendar has. Android only numbers
 * them, on every phone anew, and what Hane remembers may have come from another
 * phone in a backup. So there it has to be the same person's calendar as well.
 */
const idOf = (calendar: Calendar.Calendar): string =>
  platform === 'ios' ? calendar.id : `${calendar.id}|${calendar.ownerAccount ?? ''}`;

/** The way back, for asking the phone. */
const nativeIdOf = (id: string): string => (platform === 'ios' ? id : id.split('|')[0]!);

/**
 * Whether a calendar is switched off in the calendar app. Android then tells
 * nobody what is in it, not even that there is something it does not tell.
 */
const isHidden = (calendar: Calendar.Calendar): boolean => platform === 'android' && calendar.isVisible === false;

/**
 * Turn a native calendar into something recognisable in a picker.
 *
 * The raw values are inconsistent — iOS reports a source type of "CalDAV" for
 * both iCloud and Google, and Android puts the account address in different
 * fields depending on the provider — so this leans on whatever identifies the
 * account to a person.
 */
function accountOf(calendar: Calendar.Calendar): string {
  const sourceName = calendar.source?.name?.trim() ?? '';
  const sourceType = String(calendar.source?.type ?? '').toLowerCase();

  if (platform === 'android') {
    const account = calendar.ownerAccount ?? sourceName;
    if (account?.includes('@')) return `Google (${account})`;
    if (sourceType.includes('local') || account === 'Local') return 'On this phone';
    return account || 'Calendar';
  }

  if (sourceType.includes('local')) return 'On this phone';

  const lower = sourceName.toLowerCase();
  if (lower.includes('icloud')) return 'iCloud (Apple Calendar)';
  if (lower.includes('gmail') || lower.includes('google')) return `Google (${sourceName})`;
  if (lower.includes('exchange') || lower.includes('outlook')) return `Outlook (${sourceName})`;
  return sourceName || 'Calendar';
}

const toChoice = (calendar: Calendar.Calendar): Choice => ({
  id: idOf(calendar),
  title: calendar.title,
  account: accountOf(calendar),
  color: calendar.color ?? '#231f2b',
  writable: calendar.allowsModifications,
  hidden: isHidden(calendar),
});

/** Birthdays, public holidays and the like say nothing about anybody's day. */
function isPersonal(calendar: Calendar.Calendar): boolean {
  const kind = `${calendar.type ?? ''} ${calendar.source?.type ?? ''}`.toLowerCase();
  return !kind.includes('birthday') && !kind.includes('subscribed');
}

/** The calendars on this phone, the one new entries normally go into first. */
export async function listCalendars(): Promise<Choice[]> {
  const calendars = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).filter(isPersonal);
  const usual =
    platform === 'ios'
      ? await Calendar.getDefaultCalendarAsync().catch(() => null)
      : calendars.find((calendar) => calendar.isPrimary);
  const first = usual && idOf(usual);

  return calendars
    .map(toChoice)
    .sort(
      (a, b) =>
        Number(b.id === first) - Number(a.id === first) ||
        a.account.localeCompare(b.account) ||
        a.title.localeCompare(b.title),
    );
}

export async function listReminderLists(): Promise<Choice[]> {
  const lists = await Calendar.getCalendarsAsync(Calendar.EntityTypes.REMINDER);
  return lists.map(toChoice).filter((list) => list.writable);
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

/**
 * Written at the end of every entry, so that it is obvious in the calendar
 * where it came from and that changing it there does not change it in Hane.
 * It is also how Hane recognises its own entries.
 */
const MARK = '— from Hane';
/**
 * Not only at the very end: that is where people type when they add something
 * in their calendar app. Entries made by the first version said "shared in".
 */
const MARKED = /— (?:shared in|from) Hane/;

const withMark = (notes: string | null): string => [notes?.trim(), MARK].filter(Boolean).join('\n\n');

/** What somebody has typed below the mark is theirs, and stays. */
const belowMark = (notes: string | null | undefined): string => (notes ?? '').split(MARKED).slice(1).join('');

const time = (value: string | Date | undefined): number => new Date(value ?? NaN).getTime();

function timesOf(entry: Calendar.Event): { startsAt: number; endsAt: number } {
  return fromNativeTimes(
    { startsAt: time(entry.startDate), endsAt: time(entry.endDate), allDay: entry.allDay },
    platform,
  );
}

/** A zone from somebody else's newer phone may be one this phone has never heard of. */
function knownZone(zone: string | null): string | undefined {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

function entryFor(event: EventItem, settings: CalendarSettings): Omit<Partial<Calendar.Event>, 'id' | 'organizer'> {
  const { startsAt, endsAt } = toNativeTimes(event, platform);
  const alarm = alarmOffset(event, settings, platform);
  const zone = event.allDay ? (platform === 'android' ? 'UTC' : undefined) : knownZone(event.timezone);

  return {
    title: event.title,
    startDate: new Date(startsAt),
    endDate: new Date(endsAt),
    allDay: event.allDay,
    location: event.location,
    notes: withMark(event.notes),
    alarms: alarm === null ? [] : [{ relativeOffset: alarm }],
    ...(zone ? { timeZone: zone } : {}),
  };
}

/**
 * An entry that Hane has made, or null if it is not there any more.
 *
 * Android numbers entries just like calendars, so there it has to say that it
 * is Hane's. On a new phone, the numbers Hane remembers belong to other things.
 */
async function entryOfOurs(nativeId: string): Promise<Calendar.Event | null> {
  const entry = await Calendar.getEventAsync(nativeId).catch(() => null);
  return platform === 'ios' || MARKED.test(entry?.notes ?? '') ? entry : null;
}

const DAY = 24 * 3600_000;

/** Both spellings: iOS answers with one that the library's own list does not have. */
const CALLED_OFF = /^cancell?ed$/;

export const phoneCalendar: PhoneCalendar = {
  allowed: mayUseCalendar,
  refused: isCalendarRefused,
  numbered: platform === 'android',

  async places() {
    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    return calendars.filter((calendar) => calendar.allowsModifications && !isHidden(calendar)).map(idOf);
  },

  async hidden(calendarIds) {
    if (platform === 'ios') return [];
    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    return calendars.filter((calendar) => calendarIds.includes(idOf(calendar)) && isHidden(calendar)).map(({ id }) => id);
  },

  async ours(calendarId, events) {
    const from = Math.min(...events.map((event) => event.startsAt)) - DAY;
    const to = Math.max(...events.map((event) => event.endsAt)) + DAY;
    const entries = await Calendar.getEventsAsync([nativeIdOf(calendarId)], new Date(from), new Date(to));
    return entries
      .filter((entry) => MARKED.test(entry.notes ?? ''))
      .map((entry) => ({ nativeId: String(entry.id), title: entry.title, at: timesOf(entry).startsAt }));
  },

  create: async (calendarId, event, settings) =>
    String(await Calendar.createEventAsync(nativeIdOf(calendarId), entryFor(event, settings))),

  async update(nativeId, event, settings) {
    const before = await entryOfOurs(nativeId);
    if (!before) return false;
    await Calendar.updateEventAsync(nativeId, {
      ...entryFor(event, settings),
      notes: withMark(event.notes) + belowMark(before.notes),
    });
    return true;
  },

  async remove(nativeId, calendarId) {
    if (platform === 'android') {
      const entry = await entryOfOurs(nativeId);
      const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      if (!calendars.some((calendar) => calendar.id === entry?.calendarId && idOf(calendar) === calendarId)) return;
    }
    await Calendar.deleteEventAsync(nativeId);
  },

  async busy(calendarIds, from, to) {
    // Asking about a calendar that has gone would fail the whole question.
    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const known = calendars.filter((calendar) => calendarIds.includes(idOf(calendar)));
    if (known.length === 0) return null;
    const ids = known.filter((calendar) => !isHidden(calendar)).map(({ id }) => id);
    if (ids.length === 0) return [];

    // Android leaves out what does not both begin and end in between, such as a
    // holiday that began last week.
    const margin = platform === 'android' ? 31 * DAY : 0;
    const entries = await Calendar.getEventsAsync(ids, new Date(from - margin), new Date(to + margin));
    return entries
      .filter(
        (entry) =>
          // A meeting that was called off does not make anybody busy, and an entry
          // marked "free" is exactly that.
          !CALLED_OFF.test(entry.status ?? '') && entry.availability !== Calendar.Availability.FREE,
      )
      .map((entry) => ({
        ...timesOf(entry),
        allDay: Boolean(entry.allDay),
        label: entry.title || null,
        sourceCalendarId: String(entry.calendarId),
        externalId: String(entry.id),
        ours: MARKED.test(entry.notes ?? ''),
      }))
      .filter((block) => margin === 0 || (block.endsAt > from && block.startsAt < to));
  },
};

// ---------------------------------------------------------------------------
// To-dos
// ---------------------------------------------------------------------------

function reminderFor(task: TaskItem): Calendar.Reminder {
  const due = task.dueAt === null ? undefined : new Date(task.dueAt);
  return {
    title: task.title,
    notes: withMark(task.notes),
    completed: task.done,
    // Midnight is what "friday" without a time comes to, not an appointment.
    ...(due ? { dueDate: due, allDay: due.getHours() === 0 && due.getMinutes() === 0 } : {}),
  };
}

/**
 * Apple Reminders, for to-dos.
 *
 * Apple Notes cannot be written to by other apps, but Reminders can, and with it
 * come Siri, the widgets and the watch. One way only: Hane stays the original,
 * because merging two lists that each have their own edits and deletions is a
 * much bigger promise than it looks. Android has nothing like it to write to.
 */
export const phoneReminders: CopyTarget<TaskItem> | null =
  platform !== 'ios'
    ? null
    : {
        allowed: async () => (await Calendar.getRemindersPermissionsAsync()).granted,

        places: async () => (await listReminderLists()).map((list) => list.id),

        async ours(listId) {
          const reminders = await Calendar.getRemindersAsync([listId], null, null, null);
          return reminders
            .filter((reminder) => MARKED.test(reminder.notes ?? ''))
            .map((reminder) => ({
              nativeId: reminder.id ?? '',
              title: reminder.title ?? '',
              at: reminder.dueDate ? time(reminder.dueDate) : null,
              done: reminder.completed,
            }));
        },

        create: (listId, task) => Calendar.createReminderAsync(listId, reminderFor(task)),

        async update(nativeId, task) {
          const before = await Calendar.getReminderAsync(nativeId).catch(() => null);
          if (!before) return false;
          if (before.dueDate && task.dueAt === null) {
            // A due date can be changed but not taken away, so start over.
            await Calendar.deleteReminderAsync(nativeId);
            return false;
          }
          await Calendar.updateReminderAsync(nativeId, {
            ...reminderFor(task),
            notes: withMark(task.notes) + belowMark(before.notes),
          });
          return true;
        },

        remove: (nativeId) => Calendar.deleteReminderAsync(nativeId),
      };
