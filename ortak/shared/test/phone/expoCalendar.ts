/**
 * Stands in for expo-calendar 15, so that mobile/src/calendar/deviceCalendar.ts
 * can be tested without a phone.
 *
 * It does what the native code does (CalendarModule.kt and CalendarModule.swift)
 * in the places where the two are not alike, or not as anybody would expect.
 */

import { randomUUID } from 'node:crypto';

export type System = 'ios' | 'android';

interface OwnCalendar {
  id: string;
  title: string;
  ownerAccount: string;
  isVisible: boolean;
  allowsModifications: boolean;
}

interface Entry {
  calendarId: string;
  title: string;
  notes?: string | null;
  location?: string | null;
  startDate: number;
  endDate: number;
  allDay: boolean;
  alarms?: { relativeOffset: number }[];
}

interface Reminder {
  listId: string;
  title: string;
  notes?: string | null;
  dueDate?: number;
  completed: boolean;
}

/** The phone, for a test to set up and to look at afterwards. */
export class Phone {
  allowed = true;
  calendars: OwnCalendar[] = [
    { id: '1', title: 'Home', ownerAccount: 'ada@example.com', isVisible: true, allowsModifications: true },
    { id: '2', title: 'Family', ownerAccount: 'family@example.com', isVisible: true, allowsModifications: true },
  ];
  readonly entries = new Map<string, Entry>();
  readonly reminders = new Map<string, Reminder>();
  private counted = 0;

  constructor(readonly os: System) {}

  /** Android counts its entries. On the iPhone no two are ever called the same. */
  newId = (): string => (this.os === 'android' ? String(++this.counted) : randomUUID());

  /** Something the person has put in there themselves. */
  add(entry: Partial<Entry> & Pick<Entry, 'title' | 'startDate' | 'endDate'>): string {
    const id = this.newId();
    this.entries.set(id, { calendarId: '1', allDay: false, ...entry });
    return id;
  }

  shows = (): string[] => [...this.entries.values()].map((entry) => entry.title).sort();
}

export let phone = new Phone('ios');
export const turnOn = (os: System): Phone => (phone = new Phone(os));

export const EntityTypes = { EVENT: 'event', REMINDER: 'reminder' };
export const Availability = { BUSY: 'busy', FREE: 'free' };
export const PermissionStatus = { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' };

const permission = async () => ({
  granted: phone.allowed,
  status: phone.allowed ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
  canAskAgain: false,
});
export const getCalendarPermissionsAsync = permission;
export const requestCalendarPermissionsAsync = permission;
export const getRemindersPermissionsAsync = permission;
export const requestRemindersPermissionsAsync = permission;

function check(): void {
  if (!phone.allowed) throw new Error('E_MISSING_PERMISSIONS');
}

/** Only Android says whose a calendar is, and whether it is switched on in the calendar app. */
export async function getCalendarsAsync(kind: string) {
  check();
  if (kind === EntityTypes.REMINDER) return [{ id: 'list', title: 'Reminders', allowsModifications: true }];
  return phone.calendars.map(({ ownerAccount, isVisible, ...calendar }) =>
    phone.os === 'android' ? { ...calendar, ownerAccount, isVisible, isPrimary: calendar.id === '1' } : calendar,
  );
}
export const getDefaultCalendarAsync = async () => (await getCalendarsAsync(EntityTypes.EVENT))[0];

const iso = (at: number): string => new Date(at).toISOString();
const read = (id: string, entry: Entry) => ({ ...entry, id, startDate: iso(entry.startDate), endDate: iso(entry.endDate) });

const FOUR_YEARS = 4 * 365 * 24 * 3600_000;

/**
 * On the iPhone, whatever overlaps the time in question, or the first four years
 * of it. Android wants an entry to begin and to end in it, and has nothing to
 * say about calendars that are switched off.
 */
export async function getEventsAsync(calendarIds: string[], startDate: Date, endDate: Date) {
  check();
  if (calendarIds.length === 0) throw new Error('getEventsAsync must be called with a non-empty array');
  const from = startDate.getTime();
  const to = phone.os === 'ios' ? Math.min(endDate.getTime(), from + FOUR_YEARS) : endDate.getTime();
  const isFound = ({ calendarId, ...entry }: Entry): boolean =>
    phone.os === 'ios'
      ? entry.startDate < to && entry.endDate > from
      : entry.startDate >= from &&
        entry.endDate <= to &&
        phone.calendars.some((calendar) => calendar.id === calendarId && calendar.isVisible);
  return [...phone.entries]
    .filter(([, entry]) => calendarIds.includes(entry.calendarId) && isFound(entry))
    .map(([id, entry]) => read(id, entry));
}

export async function getEventAsync(id: string) {
  check();
  const entry = phone.entries.get(id);
  if (!entry) throw new Error('E_EVENT_NOT_FOUND');
  return read(id, entry);
}

type Details = Omit<Entry, 'calendarId' | 'startDate' | 'endDate'> & { startDate: Date; endDate: Date };
const write = (id: string, calendarId: string, details: Details): string => {
  const [startDate, endDate] = [details.startDate.getTime(), details.endDate.getTime()];
  phone.entries.set(id, { ...details, calendarId, startDate, endDate });
  return id;
};

export async function createEventAsync(calendarId: string, details: Details): Promise<string> {
  check();
  if (!phone.calendars.some(({ id }) => id === calendarId)) throw new Error('E_CALENDAR_NOT_FOUND');
  return write(phone.newId(), calendarId, details);
}

/** Android does not mind if there is nothing to change. */
export async function updateEventAsync(id: string, details: Details): Promise<string> {
  check();
  const entry = phone.entries.get(id);
  if (entry) return write(id, entry.calendarId, details);
  if (phone.os === 'ios') throw new Error('E_EVENT_NOT_FOUND');
  return id;
}

/** The iPhone does not mind if there is nothing to delete. */
export async function deleteEventAsync(id: string): Promise<void> {
  check();
  if (!phone.entries.delete(id) && phone.os === 'android') throw new Error('E_EVENT_NOT_DELETED');
}

const readReminder = (id: string, { dueDate, ...reminder }: Reminder) => ({
  ...reminder,
  id,
  ...(dueDate === undefined ? {} : { dueDate: iso(dueDate) }),
});

export async function getRemindersAsync(listIds: string[]) {
  check();
  return [...phone.reminders]
    .filter(([, reminder]) => listIds.includes(reminder.listId))
    .map(([id, reminder]) => readReminder(id, reminder));
}

export async function getReminderAsync(id: string) {
  check();
  const reminder = phone.reminders.get(id);
  if (!reminder) throw new Error('E_REMINDER_NOT_FOUND');
  return readReminder(id, reminder);
}

type ReminderDetails = Omit<Reminder, 'listId' | 'dueDate'> & { dueDate?: Date };

export async function createReminderAsync(listId: string, { dueDate, ...details }: ReminderDetails): Promise<string> {
  check();
  const id = phone.newId();
  phone.reminders.set(id, { ...details, listId, ...(dueDate ? { dueDate: dueDate.getTime() } : {}) });
  return id;
}

/** A due date can be changed, but not taken away. */
export async function updateReminderAsync(id: string, { dueDate, ...details }: ReminderDetails): Promise<string> {
  check();
  const reminder = phone.reminders.get(id);
  if (!reminder) throw new Error('E_REMINDER_NOT_FOUND');
  phone.reminders.set(id, { ...reminder, ...details, ...(dueDate ? { dueDate: dueDate.getTime() } : {}) });
  return id;
}

export async function deleteReminderAsync(id: string): Promise<void> {
  check();
  if (!phone.reminders.delete(id)) throw new Error('E_REMINDER_NOT_FOUND');
}
