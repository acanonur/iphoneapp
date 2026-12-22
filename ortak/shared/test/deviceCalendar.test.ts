/**
 * The app's own code for the phone's calendar and reminders, on something that
 * behaves like an iPhone or an Android phone (test/phone/).
 */

import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CALENDAR_SETTINGS } from '../src/calendarWork.js';
import type { CopyTarget, PhoneCalendar } from '../src/deviceCopies.js';
import type { EventItem, TaskItem } from '../src/types.js';
import type { Phone, System } from './phone/expoCalendar.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** As much of mobile/src/calendar/deviceCalendar.ts as is used here. */
interface DeviceCalendar {
  phoneCalendar: PhoneCalendar;
  phoneReminders: CopyTarget<TaskItem> | null;
  listCalendars(): Promise<{ id: string; title: string }[]>;
}
/** Not written out where it is imported: types are checked here without the app's packages. */
const DEVICE_CALENDAR = fileURLToPath(new URL('../../mobile/src/calendar/deviceCalendar.ts', import.meta.url));

let phone: Phone;
let app: DeviceCalendar;
/** What Hane calls the calendar "Home". */
let home: string;

async function start(os: System): Promise<void> {
  // The app looks up only once what kind of phone it is on.
  vi.resetModules();
  phone = (await import('./phone/expoCalendar.js')).turnOn(os);
  app = await import(DEVICE_CALENDAR);
  home = (await app.listCalendars()).find(({ title }) => title === 'Home')!.id;
}

const tomorrow = new Date().setHours(24, 0, 0, 0);
const plan = (more: Partial<EventItem> = {}) =>
  ({
    id: 'e1',
    title: 'School play',
    notes: null,
    location: null,
    startsAt: tomorrow + 17 * HOUR,
    endsAt: tomorrow + 19 * HOUR,
    allDay: false,
    timezone: 'Europe/Berlin',
    reminderMinutes: null,
    ...more,
  }) as EventItem;

describe.each(['ios', 'android'] as const)('plans in the calendar on %s', (os) => {
  beforeEach(() => start(os));

  it('writes, changes and removes them', async () => {
    const { phoneCalendar } = app;
    const id = await phoneCalendar.create(home, plan({ notes: 'Bring cake' }), DEFAULT_CALENDAR_SETTINGS);
    const entry = () => phone.entries.get(id)!;
    expect(entry()).toMatchObject({
      calendarId: '1',
      title: 'School play',
      notes: 'Bring cake\n\n— from Hane',
      startDate: tomorrow + 17 * HOUR,
      alarms: [{ relativeOffset: -30 }],
    });

    const moved = plan({ title: 'School concert', startsAt: tomorrow + 3 * DAY, endsAt: tomorrow + 4 * DAY, allDay: true });
    expect(await phoneCalendar.update(id, moved, DEFAULT_CALENDAR_SETTINGS)).toBe(true);
    expect(entry()).toMatchObject({ title: 'School concert', allDay: true, notes: '— from Hane' });
    expect(await phoneCalendar.ours(home, [moved])).toEqual([
      { nativeId: id, title: 'School concert', at: tomorrow + 3 * DAY },
    ]);

    await phoneCalendar.remove(id);
    expect(phone.shows()).toEqual([]);
    expect(await phoneCalendar.update(id, moved, DEFAULT_CALENDAR_SETTINGS)).toBe(false);
  });

  it.each([
    ['below “from Hane”', '— from Hane\nTickets are in the drawer'],
    ['right behind it', '— from Hane, tickets are in the drawer'],
    ['above it', 'Tickets are in the drawer\n\n— from Hane'],
    ['in Google Calendar on the web', '— from Hane<br>Tickets are in the drawer'],
    ['in an entry from the first version', '— shared in Hane\nTickets are in the drawer'],
  ])('knows its own entries when somebody has typed something %s', async (_where, notes) => {
    const { title, startsAt, endsAt } = plan();
    phone.add({ title, startDate: startsAt, endDate: endsAt, notes });
    phone.add({ title, startDate: startsAt, endDate: endsAt, notes: 'Tickets are in the drawer' });
    expect(await app.phoneCalendar.ours(home, [plan()])).toHaveLength(1);
  });

  it('keeps what somebody has typed below “from Hane”', async () => {
    const { phoneCalendar } = app;
    const id = await phoneCalendar.create(home, plan(), DEFAULT_CALENDAR_SETTINGS);
    phone.entries.get(id)!.notes += '\nTickets are in the drawer';
    for (const notes of ['Bring cake', 'Bring wine']) {
      await phoneCalendar.update(id, plan({ notes }), DEFAULT_CALENDAR_SETTINGS);
      expect(phone.entries.get(id)!.notes).toBe(`${notes}\n\n— from Hane\nTickets are in the drawer`);
    }
  });
});
