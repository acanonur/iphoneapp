/**
 * The app's own code for the phone's calendar and reminders, on something that
 * behaves like an iPhone or an Android phone (test/phone/).
 */

import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CALENDAR_SETTINGS, shownOfPlan, type CalendarSettings } from '../src/calendarWork.js';
import type { ProjectClient } from '../src/client.js';
import { DeviceCopies, type CopyTarget, type PhoneCalendar } from '../src/deviceCopies.js';
import { Documents } from '../src/documents.js';
import { Projects } from '../src/projects.js';
import type { EventItem, TaskItem } from '../src/types.js';
import { Folder } from './folder.js';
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

let turnOn: (os: System) => Phone;
let phone: Phone;
let app: DeviceCalendar;
/** What Mandalina calls the calendar "Home". */
let home: string;

const calendarCalled = async (title: string): Promise<string> =>
  (await app.listCalendars()).find((calendar) => calendar.title === title)!.id;

async function start(os: System): Promise<void> {
  // The app looks up only once what kind of phone it is on.
  vi.resetModules();
  ({ turnOn } = await import('./phone/expoCalendar.js'));
  phone = turnOn(os);
  app = await import(DEVICE_CALENDAR);
  home = await calendarCalled('Home');
}

// A day in June, when no clocks are changed and every day has 24 hours.
const tomorrow = new Date(2026, 5, 11).getTime();
beforeEach(() => void vi.setSystemTime(tomorrow - 15 * HOUR));
afterEach(() => void vi.useRealTimers());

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
      notes: 'Bring cake\n\n— from Mandalina',
      startDate: tomorrow + 17 * HOUR,
      alarms: [{ relativeOffset: -30 }],
    });

    const moved = plan({ title: 'School concert', startsAt: tomorrow + 3 * DAY, endsAt: tomorrow + 4 * DAY, allDay: true });
    expect(await phoneCalendar.update(id, moved, DEFAULT_CALENDAR_SETTINGS)).toBe(true);
    expect(entry()).toMatchObject({ title: 'School concert', allDay: true, notes: '— from Mandalina' });
    expect(await phoneCalendar.ours(home, [shownOfPlan(moved)])).toEqual([
      { nativeId: id, title: 'School concert', at: tomorrow + 3 * DAY },
    ]);

    await phoneCalendar.remove(id, home);
    expect(phone.shows()).toEqual([]);
    expect(await phoneCalendar.update(id, moved, DEFAULT_CALENDAR_SETTINGS)).toBe(false);
  });

  it.each([
    ['below “from Mandalina”', '— from Mandalina\nTickets are in the drawer'],
    ['right behind it', '— from Mandalina, tickets are in the drawer'],
    ['above it', 'Tickets are in the drawer\n\n— from Mandalina'],
    ['in Google Calendar on the web', '— from Mandalina<br>Tickets are in the drawer'],
    ['in an entry from when the app was called Hane', '— from Hane\nTickets are in the drawer'],
    ['in one from the first version of that', '— shared in Hane\nTickets are in the drawer'],
  ])('knows its own entries when somebody has typed something %s', async (_where, notes) => {
    const { title, startsAt, endsAt } = plan();
    phone.add({ title, startDate: startsAt, endDate: endsAt, notes });
    phone.add({ title, startDate: startsAt, endDate: endsAt, notes: 'Tickets are in the drawer' });
    expect(await app.phoneCalendar.ours(home, [shownOfPlan(plan())])).toHaveLength(1);
  });

  it('keeps what somebody has typed below “from Mandalina”, and where they have said it is', async () => {
    const { phoneCalendar } = app;
    const id = await phoneCalendar.create(home, plan(), DEFAULT_CALENDAR_SETTINGS);
    const entry = () => phone.entries.get(id)!;
    entry().notes += '\nTickets are in the drawer';
    entry().location = 'Market Street 5';
    for (const notes of ['Bring cake', 'Bring wine']) {
      await phoneCalendar.update(id, plan({ notes }), DEFAULT_CALENDAR_SETTINGS);
      expect(entry().notes).toBe(`${notes}\n\n— from Mandalina\nTickets are in the drawer`);
      expect(entry().location).toBe('Market Street 5');
    }
    await phoneCalendar.update(id, plan({ location: 'Town hall' }), DEFAULT_CALENDAR_SETTINGS);
    expect(entry().location).toBe('Town hall');
  });

  it('puts its new name under an entry from when the app was called Hane, and leaves the rest', async () => {
    const { title, startsAt, endsAt } = plan();
    const id = phone.add({ title, startDate: startsAt, endDate: endsAt, notes: 'Bring cake\n\n— from Hane\nTickets are in the drawer' });
    expect(await app.phoneCalendar.update(id, plan({ notes: 'Bring wine' }), DEFAULT_CALENDAR_SETTINGS, shownOfPlan(plan()))).toBe(true);
    expect(phone.entries.get(id)!.notes).toBe('Bring wine\n\n— from Mandalina\nTickets are in the drawer');
  });

  it('finds its entries however far apart they are, and each of them once', async () => {
    const { phoneCalendar } = app;
    const years = [0, 1, 2.9, 3, 3.1, 6, 20];
    const plans = years.map((year) => {
      const startsAt = tomorrow + year * 365 * DAY;
      return plan({ title: `In ${year} years`, startsAt, endsAt: startsAt + HOUR });
    });
    for (const one of plans) await phoneCalendar.create(home, one, DEFAULT_CALENDAR_SETTINGS);
    const found = await phoneCalendar.ours(home, plans.map(shownOfPlan).reverse());
    expect(found.map(({ title }) => title)).toEqual(plans.map(({ title }) => title));
  });
});

describe.each(['ios', 'android'] as const)('what takes up time on %s', (os) => {
  beforeEach(() => start(os));

  it('is everything that is going on in between, and says what Mandalina has put there', async () => {
    const add = (title: string, from: number, to: number, more = {}) =>
      phone.add({ title, startDate: tomorrow + from * DAY, endDate: tomorrow + to * DAY, ...more });
    add('Over', -3, -1);
    add('Holiday', -3, 2);
    add('Lunch', 1, 1.1, { notes: 'With Ben' });
    add('Dinner', 2, 2.1, { notes: 'With Mia\n\n— from Mandalina' });
    add('Festival', 29, 33);
    add('Too late', 31, 32);
    add('Not chosen', 1, 2, { calendarId: '2' });

    const found = await app.phoneCalendar.busy([home], tomorrow, tomorrow + 30 * DAY);
    expect(found.map(({ label, ours }) => [label, ours])).toEqual([
      ['Holiday', false],
      ['Lunch', false],
      ['Dinner', true],
      ['Festival', false],
    ]);
  });
});

describe('to-dos in Reminders', () => {
  beforeEach(() => start('ios'));

  it('writes, changes and removes them, and keeps what somebody has typed there', async () => {
    const reminders = app.phoneReminders!;
    const todo = (more: Partial<TaskItem> = {}) =>
      ({ title: 'Buy flowers', notes: null, dueAt: null, done: false, ...more }) as TaskItem;
    const id = await reminders.create('list', todo(), DEFAULT_CALENDAR_SETTINGS);
    phone.reminders.get(id)!.notes += '\nThe yellow ones';

    const change = (more: Partial<TaskItem>) => reminders.update(id, todo(more), DEFAULT_CALENDAR_SETTINGS);
    expect(await change({ dueAt: tomorrow, notes: 'For Mia' })).toBe(true);
    expect(phone.reminders.get(id)!.notes).toBe('For Mia\n\n— from Mandalina\nThe yellow ones');
    expect(await reminders.ours('list', [])).toEqual([{ nativeId: id, title: 'Buy flowers', at: tomorrow, done: false }]);

    // Reminders does not take a date away, so there has to be a new one.
    expect(await change({ dueAt: null })).toBe(false);
    expect(phone.reminders.size).toBe(0);
  });

  it('has none on Android', async () => {
    await start('android');
    expect(app.phoneReminders).toBeNull();
  });
});

/** Mandalina as a whole, with everything but the screens. */
let projects: Projects;
let copies: DeviceCopies;

async function openApp(): Promise<void> {
  let nextId = 0;
  const nowhere = {
    createSpace: async () => ({
      token: 't',
      user: { id: 'ada', spaceId: 's', name: 'Ada', color: '', createdAt: 0 },
      space: { id: 's', name: 'Home', inviteCode: 'ABCD-2345', baseCurrency: 'EUR' },
      features: [],
    }),
    push: () => new Promise(() => undefined),
  };
  projects = new Projects({
    documents: new Documents(new Folder()),
    newId: (prefix = 'id') => `${prefix}-${++nextId}`,
    connect: () => nowhere as unknown as ProjectClient,
  });
  await projects.open();
  copies = new DeviceCopies(projects, { calendar: app.phoneCalendar });
}

function choose(id: string, change: Partial<CalendarSettings>): void {
  projects.setOnThisPhone(id, { settings: { ...projects.get(id)!.phone.settings, ...change } });
}

function add(projectId: string, id: string, title: string, inDays: number): void {
  const startsAt = tomorrow + inDays * DAY + 17 * HOUR;
  projects.edit(projectId, 'events', [{ ...plan({ id, title, startsAt, endsAt: startsAt + HOUR }) }]);
}

/** What somebody sees in their calendar app: "2 Yoga, 30 min before". */
const agenda = (): string[] =>
  [...phone.entries.values()]
    .sort((a, b) => a.startDate - b.startDate)
    .map(({ title, startDate, alarms }) => {
      const alarm = alarms?.[0] ? `, ${-alarms[0].relativeOffset} min before` : '';
      return `${Math.floor((startDate - tomorrow) / DAY)} ${title}${alarm}`;
    });

describe('an Android phone that was set up from a backup of another', () => {
  beforeEach(async () => {
    await start('android');
    await openApp();
  });

  /**
   * Mandalina's own files come along, and the entries with the person's account. But
   * Android numbers both entries and calendars, and here it does so anew.
   */
  function moveToNewPhone(calendars = phone.calendars): void {
    const { entries } = phone;
    phone = turnOn('android');
    phone.calendars = calendars;
    const { id: calendarId } = calendars.find(({ ownerAccount }) => ownerAccount === 'ada@example.com')!;
    phone.add({ calendarId, title: 'Flight to Rome', startDate: tomorrow, endDate: tomorrow + HOUR });
    for (const entry of [...entries.values()].reverse()) phone.add({ ...entry, calendarId });
    copies = new DeviceCopies(projects, { calendar: app.phoneCalendar });
  }

  it('leaves alone what has the numbers of its old entries', async () => {
    const id = phone.add({ title: 'Flight to Rome', startDate: tomorrow, endDate: tomorrow + HOUR });
    expect(await app.phoneCalendar.update(id, plan(), DEFAULT_CALENDAR_SETTINGS)).toBe(false);
    await app.phoneCalendar.remove(id, home);
    expect(phone.shows()).toEqual(['Flight to Rome']);
  });

  it('finds its entries again under their new numbers', async () => {
    const { id } = projects.personal;
    const band = projects.start('Band');
    for (const project of [id, band.id]) choose(project, { calendarId: home });
    add(id, 'e0', 'Lunch', -3);
    add(id, 'e1', 'Dentist', 1);
    add(id, 'e2', 'Yoga', 2);
    add(band.id, 'e3', 'Rehearsal', 3);
    add(id, 'e4', 'Yoga', 9);
    add(id, 'e5', 'Dinner', 10);
    await copies.run();
    const before = agenda();

    moveToNewPhone();
    // Cancelled since the backup was made. The entry still says which one it was.
    projects.edit(id, 'events', [], ['e5']);
    await copies.run();
    expect(agenda()).toEqual([before[0], '0 Flight to Rome', ...before.slice(1, -1)]);

    choose(id, { defaultReminderMinutes: 60 });
    projects.edit(id, 'events', [], ['e2']);
    for (let looks = 0; looks < 2; looks++) await copies.run({ returning: true });
    expect(agenda()).toEqual([
      '-3 Lunch, 60 min before',
      '0 Flight to Rome',
      '1 Dentist, 60 min before',
      '3 Rehearsal, 30 min before',
      '9 Yoga, 60 min before',
    ]);
  });

  const office = { id: '1', title: 'Office', ownerAccount: 'office@example.com', isVisible: true, allowsModifications: true };

  it('goes on in the chosen calendar, whatever number that has now', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: home });
    add(id, 'e1', 'Dentist', 1);
    await copies.run();
    moveToNewPhone([office, { ...office, id: '2', title: 'Home', ownerAccount: 'ada@example.com' }]);
    add(id, 'e2', 'Therapy', 4);
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBeNull();
    expect(phone.shows()).toEqual(['Dentist', 'Flight to Rome', 'Therapy']);
    expect([...phone.entries.values()].map((entry) => entry.calendarId)).toEqual(['2', '2', '2']);
    expect(projects.personal.phone.settings.calendarId).toBe(await calendarCalled('Home'));
  });

  it('leaves alone what somebody else’s Mandalina has put there, even under a number it remembers', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: home });
    for (const [n, title] of ['Dentist', 'School play', 'Yoga'].entries()) add(id, `e${n}`, title, n + 1);
    await copies.run();
    const [cancelled] = phone.entries.keys();
    const entry = phone.entries.get(cancelled!)!;
    phone.entries.delete(cancelled!);
    phone.entries.set(cancelled!, { ...entry, title: 'Ben, physio', startDate: tomorrow + 5 * DAY, endDate: tomorrow + 5 * DAY + HOUR });
    projects.edit(id, 'events', [], ['e0']);
    copies = new DeviceCopies(projects, { calendar: app.phoneCalendar });
    await copies.run();
    expect(phone.shows()).toEqual(['Ben, physio', 'School play', 'Yoga']);
  });

  it('still knows an entry that somebody has moved by hand, when there is another where it was', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: home });
    add(id, 'e1', 'Dentist Mia', 1);
    await copies.run();
    const [mine] = phone.entries.keys();
    const entry = phone.entries.get(mine!)!;
    // Written by somebody else's phone, which has only seen the plan.
    phone.add({ ...entry });
    phone.entries.set(mine!, { ...entry, startDate: entry.startDate + HOUR, endDate: entry.endDate + HOUR });
    await copies.run({ returning: true });
    projects.edit(id, 'events', [], ['e1']);
    await copies.run();
    expect([...phone.entries.keys()]).not.toContain(mine);
    expect(phone.entries.size).toBe(1);
  });

  it('does not take somebody else’s entry for its own when one of the two was deleted by hand', async () => {
    const { id } = projects.start('Family');
    await projects.share(id, { serverUrl: 'https://example.com', userName: 'Ada' });
    choose(id, { calendarId: home });
    for (const [n, title] of ['Dentist', 'School play', 'Yoga'].entries()) add(id, `e${n}`, title, n + 1);
    await copies.run();
    const [mine] = phone.entries.keys();
    const theirs = phone.add({ ...phone.entries.get(mine!)! });
    phone.entries.delete(mine!);
    await copies.run({ returning: true });
    const copy = projects.get(id)!.phone.calendarCopies.find((one) => one.id === 'e0');
    expect(copy).toMatchObject({ nativeId: theirs, foreign: true });
  });

  it('does not take a calendar for the chosen one because it has the same number', async () => {
    const { id } = projects.personal;
    const band = projects.start('Band');
    for (const project of [id, band.id]) choose(project, { calendarId: home });
    add(id, 'e1', 'Dentist', 1);
    add(band.id, 'e2', 'Rehearsal', 2);
    add(band.id, 'e3', 'Concert', 3);
    await copies.run();

    // Renamed since the backup, so nothing says which one it was.
    moveToNewPhone([office, { ...office, id: '2', title: 'Our plans', ownerAccount: 'ada@example.com' }]);
    add(id, 'e4', 'Therapy', 4);
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBe('gone');
    expect(phone.shows()).toEqual(['Concert', 'Dentist', 'Flight to Rome', 'Rehearsal']);

    // Chosen again, one project after the other.
    home = await calendarCalled('Our plans');
    for (const project of [id, band.id]) {
      choose(project, { calendarId: home });
      await copies.run();
    }
    expect(phone.shows()).toEqual(['Concert', 'Dentist', 'Flight to Rome', 'Rehearsal', 'Therapy']);
    expect([...phone.entries.values()].map((entry) => entry.calendarId)).toEqual(['2', '2', '2', '2', '2']);
  });
});

describe('on Android, a calendar that is switched off in the calendar app', () => {
  beforeEach(async () => {
    await start('android');
    await openApp();
  });

  const switchHome = (isVisible: boolean): void => {
    phone.calendars = phone.calendars.map((calendar) => (calendar.title === 'Home' ? { ...calendar, isVisible } : calendar));
  };

  it('gets nothing written into it, because nobody can say what is there already', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: home });
    phone.add({ title: 'Dentist', startDate: tomorrow + DAY + 17 * HOUR, endDate: tomorrow + DAY + 18 * HOUR, notes: '— from Mandalina' });
    add(id, 'e1', 'Dentist', 1);
    switchHome(false);
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBe('hidden');
    expect(phone.shows()).toEqual(['Dentist']);

    switchHome(true);
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBeNull();
    expect(agenda()).toEqual(['1 Dentist, 30 min before']);

    phone.calendars = [];
    add(id, 'e2', 'Yoga', 2);
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBe('gone');
  });

  it('still takes up the time it was last seen to', async () => {
    const { id } = projects.start('Family');
    await projects.share(id, { serverUrl: 'https://example.com', userName: 'Ada' });
    const busy = (): string[] =>
      Object.values(projects.get(id)!.entities.busyBlocks).map((block) => String(block.label)).sort();
    const calendarIds = [home, await calendarCalled('Family')];
    phone.add({ title: 'Work', startDate: tomorrow, endDate: tomorrow + HOUR });
    phone.add({ title: 'Swimming', calendarId: '2', startDate: tomorrow, endDate: tomorrow + HOUR });
    choose(id, { availabilityCalendarIds: calendarIds, shareBusyTitles: true });
    await copies.run();
    expect(busy()).toEqual(['Swimming', 'Work']);

    switchHome(false);
    phone.add({ title: 'Football', calendarId: '2', startDate: tomorrow + DAY, endDate: tomorrow + DAY + HOUR });
    copies = new DeviceCopies(projects, { calendar: app.phoneCalendar });
    await copies.run();
    expect(busy()).toEqual(['Football', 'Swimming', 'Work']);

    choose(id, { availabilityCalendarIds: [home] });
    await copies.run();
    expect(busy()).toEqual(['Work']);
    choose(id, { shareBusyTitles: false });
    await copies.run();
    expect(busy()).toEqual(['null']);
    choose(id, { availabilityCalendarIds: calendarIds.slice(1) });
    await copies.run();
    expect(busy()).toEqual(['null', 'null']);
  });
});
