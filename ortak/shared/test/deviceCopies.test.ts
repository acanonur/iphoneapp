import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarBlock } from '../src/availability.js';
import type { CalendarSettings } from '../src/calendarWork.js';
import type { ProjectClient } from '../src/client.js';
import { DeviceCopies, type CopyTarget, type FoundEntry, type PhoneCalendar, type Place } from '../src/deviceCopies.js';
import { Documents } from '../src/documents.js';
import { Projects, type Project } from '../src/projects.js';
import type { EventItem, TaskItem } from '../src/types.js';
import { Folder } from './folder.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

interface Entry {
  place: string;
  title: string;
  at: number | null;
  done?: boolean;
  alarm?: number | null;
  byApp: boolean;
}

/** The calendar or reminders app of a phone, with a person who can meddle with it. */
class App<T extends EventItem | TaskItem> implements CopyTarget<T> {
  readonly entries = new Map<string, Entry>();
  /** By what they are called, where that is not the same as the id. */
  calendars: (string | [id: string, name: string])[] = ['home', 'work'];
  mayUse = true;
  /** Titles this app refuses to take. */
  refuses = new Set<string>();
  /** Every question put to it, to see when it is left in peace. */
  calls: string[] = [];
  onCreate: (() => void) | null = null;
  private nextId = 0;

  allowed = async (): Promise<boolean> => {
    this.calls.push('allowed');
    return this.mayUse;
  };
  places = async (): Promise<Place[]> =>
    this.calendars.map((calendar) => {
      const [id, name] = typeof calendar === 'string' ? [calendar, calendar] : calendar;
      return { id, name, writable: true, hidden: false };
    });

  async ours(place: string): Promise<FoundEntry[]> {
    return [...this.entries]
      .filter(([, entry]) => entry.byApp && entry.place === place)
      .map(([nativeId, { title, at, done }]) => ({ nativeId, title, at, done }));
  }

  async create(place: string, record: T, settings: CalendarSettings): Promise<string> {
    this.calls.push(`create ${record.title}`);
    if (this.refuses.has(record.title)) throw new Error('No.');
    const nativeId = `native-${++this.nextId}`;
    this.entries.set(nativeId, { place, byApp: true, alarm: settings.defaultReminderMinutes, ...describeRecord(record) });
    this.onCreate?.();
    return nativeId;
  }

  async update(nativeId: string, record: T, settings: CalendarSettings): Promise<boolean> {
    this.calls.push(`update ${record.title}`);
    if (this.refuses.has(record.title)) throw new Error('No.');
    const entry = this.entries.get(nativeId);
    if (!entry) return false;
    this.entries.set(nativeId, { ...entry, alarm: settings.defaultReminderMinutes, ...describeRecord(record) });
    return true;
  }

  async remove(nativeId: string): Promise<void> {
    if (!this.entries.delete(nativeId)) throw new Error('No such entry.');
  }

  /** What somebody opening the app would see. */
  shows(place?: string): string[] {
    return [...this.entries.values()]
      .filter((entry) => !place || entry.place === place)
      .map((entry) => `${entry.title}${entry.done ? ' (done)' : ''}`)
      .sort();
  }
}

function describeRecord(record: EventItem | TaskItem): Pick<Entry, 'title' | 'at' | 'done'> {
  return 'startsAt' in record
    ? { title: record.title, at: record.startsAt }
    : { title: record.title, at: record.dueAt, done: record.done };
}

class CalendarApp extends App<EventItem> implements PhoneCalendar {
  busyTimes: CalendarBlock[] = [];
  /** Whether somebody who may not use it was told so, or has not asked yet. */
  saidNo = true;
  refused = async (): Promise<boolean> => !this.mayUse && this.saidNo;
  busy = async (calendarIds: readonly string[]): Promise<CalendarBlock[]> => {
    this.calls.push('busy');
    return this.busyTimes.filter((block) => calendarIds.includes(block.sourceCalendarId ?? ''));
  };
}

let folder: Folder;
let projects: Projects;
let calendar: CalendarApp;
let reminders: App<TaskItem>;
let copies: DeviceCopies;
let nextId = 0;

const nowhere = { push: () => new Promise(() => undefined) } as unknown as ProjectClient;

async function openApp(): Promise<void> {
  projects = new Projects({
    documents: new Documents(folder),
    newId: (prefix = 'id') => `${prefix}-${++nextId}`,
    connect: () => nowhere,
    saveDelayMs: 0,
    syncDelayMs: 1_000_000,
  });
  await projects.open();
  copies = new DeviceCopies(projects, { calendar, reminders });
}

beforeEach(async () => {
  folder = new Folder();
  calendar = new CalendarApp();
  reminders = new App<TaskItem>();
  await openApp();
});

function choose(id: string, change: Partial<CalendarSettings>): void {
  projects.setOnThisPhone(id, { settings: { ...projects.get(id)!.phone.settings, ...change } });
}

function plan(id: string, title: string, inHours = 24, projectId = projects.personal.id): void {
  const startsAt = Date.now() + inHours * HOUR;
  projects.edit(projectId, 'events', [{ id, title, startsAt, endsAt: startsAt + HOUR, allDay: false, reminderMinutes: null }]);
}

function todo(id: string, title: string, more = {}): void {
  projects.edit(projects.personal.id, 'tasks', [{ id, title, done: false, dueAt: null, assigneeId: null, doneBy: null, ...more }]);
}

describe('plans in the phone’s calendar', () => {
  it('leaves the calendar alone until one is chosen', async () => {
    plan('e1', 'Dentist');
    await copies.run();
    expect(calendar.calls).toEqual([]);
  });

  it('writes, changes and removes entries, and never makes a second one', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    plan('e2', 'Dinner');
    await copies.run();
    expect(calendar.shows('home')).toEqual(['Dentist', 'Dinner']);

    calendar.calls = [];
    await copies.run();
    expect(calendar.calls).toEqual([]);

    projects.edit(id, 'events', [{ id: 'e1', title: 'Dentist, upstairs' }], ['e2']);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist, upstairs']);
    expect(calendar.calls).toContain('update Dentist, upstairs');
  });

  it('carries on where it left off after the app was closed', async () => {
    choose(projects.personal.id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    await copies.run();
    projects.flush();

    await openApp();
    projects.edit(projects.personal.id, 'events', [{ id: 'e1', title: 'Dentist, upstairs' }]);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist, upstairs']);
  });

  it('takes over entries it made but has no record of, and nobody else’s', async () => {
    choose(projects.personal.id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    plan('e2', 'Dentist');
    plan('e3', 'Yoga');
    const at = (id: string) => projects.personal.entities.events[id]!.startsAt as number;
    calendar.entries.set('a', { place: 'home', title: 'Dentist', at: at('e1'), byApp: true });
    calendar.entries.set('b', { place: 'home', title: 'Yoga', at: at('e3'), byApp: false });
    await copies.run();

    expect(calendar.shows()).toEqual(['Dentist', 'Dentist', 'Yoga', 'Yoga']);
    const byPlan = new Map(projects.personal.phone.calendarCopies.map((copy) => [copy.id, copy.nativeId]));
    expect([byPlan.get('e1'), byPlan.get('e2')]).toContain('a');
    expect(byPlan.get('e3')).not.toBe('b');
    expect(new Set(byPlan.values()).size).toBe(3);
  });

  it('brings back an entry deleted by hand if its plan changes, unless it is over', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    plan('e2', 'Yesterday’s yoga', -20);
    await copies.run();
    calendar.entries.clear();

    await copies.run();
    expect(calendar.shows()).toEqual([]);

    projects.edit(id, 'events', [{ id: 'e1', title: 'Dentist, upstairs' }, { id: 'e2', title: 'Yoga, nice' }]);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist, upstairs']);
    expect(projects.personal.phone.calendarCopies.map((copy) => copy.id)).toEqual(['e1']);
  });

  it('moves everything over when another calendar is chosen', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    await copies.run();
    choose(id, { calendarId: 'work' });
    await copies.run();
    expect(calendar.shows('home')).toEqual([]);
    expect(calendar.shows('work')).toEqual(['Dentist']);
  });

  it('changes the alarm of every entry when another one is chosen', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    plan('e2', 'Dinner');
    await copies.run();
    const alarms = () => [...calendar.entries.values()].map((entry) => entry.alarm);
    expect(alarms()).toEqual([30, 30]);

    choose(id, { defaultReminderMinutes: 1440 });
    await copies.run();
    choose(id, { defaultReminderMinutes: null });
    await copies.run();
    expect(alarms()).toEqual([null, null]);
    expect(calendar.shows()).toEqual(['Dentist', 'Dinner']);
  });

  it('leaves entries where they are when copying is switched off', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    await copies.run();
    choose(id, { calendarId: null });
    projects.edit(id, 'events', [], ['e1']);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist']);
  });

  it('keeps an entry with its plan when that is taken along to a new project', async () => {
    choose(projects.personal.id, { calendarId: 'home' });
    plan('e1', 'Ferry');
    await copies.run();
    const holiday = projects.start('Holiday', { bring: ['plans'] });
    await copies.run();
    projects.edit(holiday.id, 'events', [{ id: 'e1', title: 'Ferry at nine' }]);
    await copies.run();
    expect(calendar.shows()).toEqual(['Ferry at nine']);
  });

  it('removes an entry again if its plan was deleted while it was being written', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    calendar.onCreate = () => projects.edit(id, 'events', [], ['e1']);
    await copies.run();
    expect(calendar.shows()).toEqual([]);
    expect(projects.personal.phone.calendarCopies).toEqual([]);
  });

  it('never works on the same thing twice at once', async () => {
    choose(projects.personal.id, { calendarId: 'home' });
    for (let i = 0; i < 60; i++) plan(`e${i}`, `Plan ${i}`, i + 1);
    const first = copies.run();
    await Promise.resolve();
    plan('late', 'Added in the meantime');
    await Promise.all([first, copies.run(), copies.run(), copies.run()]);
    expect(calendar.entries.size).toBe(61);
  });
});

describe('on a new phone where the calendars have other ids', () => {
  let own: string;

  /** Set up from a backup: Mandalina remembers everything, and everything is called something else. */
  async function moveToNewPhone(calendars: [id: string, name: string][], reNumber = true): Promise<void> {
    projects.flush();
    const { entries } = calendar;
    const lists = reminders.entries;
    calendar = new CalendarApp();
    reminders = new App<TaskItem>();
    for (const app of [calendar, reminders]) app.calendars = calendars;
    const idNow = new Map(calendars.map(([id, name]) => [name, id]));
    for (const [app, before] of [[calendar, entries], [reminders, lists]] as const) {
      for (const [nativeId, entry] of before) {
        app.entries.set(reNumber ? `new-${nativeId}` : nativeId, { ...entry, place: idNow.get(entry.place) ?? entry.place });
      }
    }
    await openApp();
  }

  beforeEach(async () => {
    own = projects.personal.id;
    choose(own, { calendarId: 'home', reminderListId: 'home' });
    plan('e1', 'Dentist');
    plan('e2', 'Dinner', 48);
    todo('t1', 'Buy stamps');
    await copies.run();
  });

  it.each([true, false])('goes on where it was, whether or not entries have new ids too: %s', async (reNumber) => {
    await moveToNewPhone([['h2', 'home'], ['w2', 'work']], reNumber);
    await copies.run();
    expect(projects.personal.phone.settings).toMatchObject({ calendarId: 'h2', reminderListId: 'h2' });
    projects.edit(own, 'events', [{ id: 'e1', title: 'Dentist, upstairs' }], ['e2']);
    projects.edit(own, 'tasks', [{ id: 't1', done: true }]);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist, upstairs']);
    expect(reminders.shows()).toEqual(['Buy stamps (done)']);

    choose(own, { calendarId: 'w2' });
    await copies.run();
    expect(calendar.shows('h2')).toEqual([]);
    expect(calendar.shows('w2')).toEqual(['Dentist, upstairs']);
  });

  it('finds what was changed or cancelled on another phone since the backup', async () => {
    projects.edit(own, 'events', [{ id: 'e1', title: 'Dentist, upstairs' }], ['e2']);
    await moveToNewPhone([['h2', 'home']]);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist, upstairs']);
  });

  it('asks which one it is if there are two of that name', async () => {
    await moveToNewPhone([['h2', 'home'], ['h3', 'home']]);
    plan('e3', 'Concert', 72);
    await copies.run();
    expect(copies.trouble(own, 'calendar')).toBe('gone');
    expect(projects.personal.phone.settings.calendarId).toBe('home');
  });

  it('does not take an empty calendar for the one that was there before', async () => {
    await moveToNewPhone([['h2', 'home']]);
    calendar.entries.clear();
    await copies.run();
    choose(own, { calendarId: 'h2' });
    await copies.run();
    expect(calendar.shows('h2')).toEqual(['Dentist', 'Dinner']);
  });

  it('remembers a calendar by the name it has got since', async () => {
    calendar.calendars = reminders.calendars = [['home', 'our plans'], 'work'];
    await copies.run({ returning: true });
    await moveToNewPhone([['h2', 'our plans'], ['h3', 'home']]);
    for (const entry of calendar.entries.values()) entry.place = 'h2';
    await copies.run();
    expect(projects.personal.phone.settings.calendarId).toBe('h2');
  });
});

describe('when something is in the way', () => {
  it('says so, asks nothing, and carries on once it is allowed', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    calendar.mayUse = false;
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBe('permission');

    calendar.mayUse = true;
    await copies.run({ returning: true });
    expect(copies.trouble(id, 'calendar')).toBeNull();
    expect(calendar.shows()).toEqual(['Dentist']);
  });

  it('says so when the calendar is not on the phone any more', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    calendar.calendars = ['work'];
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBe('gone');

    choose(id, { calendarId: 'work' });
    await copies.run();
    expect(copies.trouble(id, 'calendar')).toBeNull();
    expect(calendar.shows('work')).toEqual(['Dentist']);
  });

  it('does not add a second entry because the first could not be changed', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Dentist');
    await copies.run();
    calendar.refuses.add('Dentist, upstairs');
    projects.edit(id, 'events', [{ id: 'e1', title: 'Dentist, upstairs' }]);
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist']);
    expect(copies.trouble(id, 'calendar')).toBe('failed');

    calendar.refuses.clear();
    await copies.run({ returning: true });
    expect(calendar.shows()).toEqual(['Dentist, upstairs']);
  });

  it('does not let one plan hold up the others, or keep trying it', async () => {
    const { id } = projects.personal;
    choose(id, { calendarId: 'home' });
    plan('e1', 'Impossible', 1);
    plan('e2', 'Dentist', 2);
    calendar.refuses.add('Impossible');
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist']);
    expect(copies.trouble(id, 'calendar')).toBe('failed');

    calendar.calls = [];
    await copies.run();
    expect(calendar.calls).toEqual([]);
    expect(copies.trouble(id, 'calendar')).toBe('failed');

    calendar.refuses.clear();
    await copies.run({ returning: true });
    expect(calendar.shows()).toEqual(['Dentist', 'Impossible']);
    expect(copies.trouble(id, 'calendar')).toBeNull();
  });
});

describe('to-dos in Reminders', () => {
  it('copies, ticks off and removes them', async () => {
    const { id } = projects.personal;
    choose(id, { reminderListId: 'home' });
    todo('t1', 'Buy stamps');
    todo('t2', 'Call the bank');
    todo('t3', 'Already done', { done: true });
    await copies.run();
    expect(reminders.shows()).toEqual(['Buy stamps', 'Call the bank']);

    projects.edit(id, 'tasks', [{ id: 't1', done: true }], ['t2']);
    await copies.run();
    expect(reminders.shows()).toEqual(['Buy stamps (done)']);
  });

  it('knows a reminder again whose time has lost its seconds', async () => {
    choose(projects.personal.id, { reminderListId: 'home' });
    const nine = new Date(Date.now() + 24 * HOUR).setHours(9, 0, 0, 0);
    todo('t1', 'Water the plants', { dueAt: nine + 1000 });
    reminders.entries.set('a', { place: 'home', title: 'Water the plants', at: nine, byApp: true });
    await copies.run();
    expect(reminders.shows()).toEqual(['Water the plants']);
  });

  it('works on phones that have none', async () => {
    copies = new DeviceCopies(projects, { calendar, reminders: null });
    choose(projects.personal.id, { calendarId: 'home', reminderListId: 'home' });
    todo('t1', 'Buy stamps');
    plan('e1', 'Dentist');
    await copies.run();
    expect(calendar.shows()).toEqual(['Dentist']);
    expect(reminders.calls).toEqual([]);
  });
});

describe('a project that leaves this phone', () => {
  it('takes what is still ahead with it, and leaves the past in the calendar', async () => {
    choose(projects.personal.id, { calendarId: 'home', reminderListId: 'home' });
    const home = projects.start('Home');
    plan('e1', 'Next week', 7 * 24, home.id);
    plan('e2', 'Yesterday', -24, home.id);
    projects.edit(home.id, 'tasks', [
      { id: 't1', title: 'Open', done: false, dueAt: null },
      { id: 't2', title: 'Done later', done: false, dueAt: null },
    ]);
    plan('e3', 'My own', 7 * 24);
    await copies.run();
    projects.edit(home.id, 'tasks', [{ id: 't2', done: true }]);
    await copies.run();

    await copies.takeOut(projects.forget(home.id)!);
    expect(calendar.shows()).toEqual(['My own', 'Yesterday']);
    expect(reminders.shows()).toEqual(['Done later (done)']);
  });

  it('is not copied any further once it has', async () => {
    const home = projects.start('Home');
    choose(home.id, { calendarId: 'home' });
    plan('e1', 'Dinner', 24, home.id);
    plan('e2', 'Flight', 48, home.id);
    calendar.onCreate = () => projects.forget(home.id);
    await copies.run();
    expect(calendar.calls.filter((call) => call.startsWith('create'))).toEqual(['create Dinner']);
    expect(calendar.shows()).toEqual([]);
  });
});

describe('busy times', () => {
  /** A project with other people in it, without needing a server for that. */
  async function sharedProject(): Promise<Project> {
    const { id } = projects.start('Home');
    projects.flush();
    for (const name of folder.list().filter((file) => file.startsWith(`project-${id}.`))) {
      const saved = folder.contents.get(name)!;
      folder.contents.set(
        name,
        saved.replace('"share":null', `"share":${JSON.stringify({
          serverUrl: 'https://example.com', token: 't', spaceId: 's', inviteCode: 'ABCD-2345', features: [], rev: 0,
        })}`),
      );
    }
    await openApp();
    return projects.get(id)!;
  }

  const meeting = (externalId: string, inHours: number, label = 'Secret meeting'): CalendarBlock => ({
    startsAt: Date.now() + inHours * HOUR,
    endsAt: Date.now() + (inHours + 1) * HOUR,
    label,
    sourceCalendarId: 'work',
    externalId,
  });
  const published = (id: string) => Object.values(projects.get(id)!.entities.busyBlocks);

  it('says when, and says with what only if that was asked for', async () => {
    const { id } = await sharedProject();
    calendar.busyTimes = [meeting('m1', 2), meeting('m2', 26)];
    choose(id, { availabilityCalendarIds: ['work'] });
    await copies.run();
    expect(published(id).map((block) => block.label)).toEqual([null, null]);
    expect(JSON.stringify(projects.get(id))).not.toContain('Secret');

    choose(id, { shareBusyTitles: true });
    await copies.run();
    expect(published(id).map((block) => block.label)).toEqual(['Secret meeting', 'Secret meeting']);
  });

  describe('from a calendar that Mandalina copies plans into', () => {
    let id: string;

    beforeEach(async () => {
      ({ id } = await sharedProject());
      choose(id, { calendarId: 'work', availabilityCalendarIds: ['work'], shareBusyTitles: true });
      choose(projects.personal.id, { calendarId: 'work' });
      calendar.busy = async () =>
        [...calendar.entries].map(([externalId, { title, at, byApp }]) => ({
          startsAt: at!, endsAt: at! + HOUR, label: title, sourceCalendarId: 'work', externalId, ours: byApp,
        }));
    });

    const put = (title: string, inHours: number, byApp: boolean) =>
      calendar.entries.set(title, { place: 'work', title, at: Date.now() + inHours * HOUR, byApp });
    const entry = (title: string) => [...calendar.entries.values()].find((one) => one.title === title)!;

    /** What the others get to know: "2: Lunch" for something called that in two hours. */
    const told = async (): Promise<string[]> => {
      copies = new DeviceCopies(projects, { calendar, reminders });
      await copies.run();
      return published(id)
        .map(({ startsAt, label }) => `${Math.round((Number(startsAt) - Date.now()) / HOUR)}: ${label}`)
        .sort();
    };

    it('does not repeat the project’s own plans, and never says what those from elsewhere are', async () => {
      put('Lunch', 2, false);
      plan('e1', 'Our dinner', 3, id);
      plan('e2', 'My dentist', 4);
      expect(await told()).toEqual(['2: Lunch', '4: null']);
    });

    it('nor after a plan was renamed, or “from Mandalina” deleted in the calendar', async () => {
      plan('e1', 'Our dinner', 3, id);
      plan('e2', 'Our walk', 4, id);
      plan('e3', 'My dentist', 5);
      plan('e4', 'My therapy', 6);
      await copies.run();
      calendar.refuses.add('Our breakfast').add('My surgery');
      projects.edit(id, 'events', [{ id: 'e1', title: 'Our breakfast' }]);
      projects.edit(projects.personal.id, 'events', [{ id: 'e3', title: 'My surgery' }]);
      entry('Our walk').byApp = false;
      entry('My therapy').byApp = false;
      expect(await told()).toEqual(['5: null', '6: null']);
    });

    it('nor when somebody else’s phone has put them there', async () => {
      choose(id, { calendarId: null });
      put('Our dinner', 3, true);
      put('Ben’s therapy', 4, true);
      plan('e1', 'Our dinner', 3, id);
      projects.edit(id, 'events', [{ id: 'e1', startsAt: entry('Our dinner').at }]);
      expect(await told()).toEqual(['4: null']);
    });

    it('nor once the project they were from has been left', async () => {
      const band = projects.start('Band');
      choose(band.id, { calendarId: 'work' });
      plan('e1', 'Rehearsal', -2, band.id);
      await copies.run();
      await copies.takeOut(projects.forget(band.id)!);
      expect(await told()).toEqual(['-2: null']);
    });

    it('tells them at once about a plan that was added, moved or deleted in Mandalina', async () => {
      const times = () => published(id).map(({ startsAt }) => Math.round((Number(startsAt) - Date.now()) / HOUR));
      await copies.run();
      plan('e1', 'Yoga', 5);
      await copies.run();
      expect(times()).toEqual([5]);
      plan('e1', 'Yoga', 7);
      await copies.run();
      expect(times()).toEqual([7]);
      projects.edit(projects.personal.id, 'events', [], ['e1']);
      await copies.run();
      expect(times()).toEqual([]);
    });

    it('tells them when an entry was moved in the calendar, or made weekly there', async () => {
      plan('e1', 'Our dinner', 3, id);
      plan('e2', 'Our swimming', 5, id);
      await copies.run();
      entry('Our dinner').at! += 4 * HOUR;
      const busy = calendar.busy;
      calendar.busy = async () =>
        (await busy([])).flatMap((block) =>
          block.label === 'Our swimming'
            ? [0, 7].map((days) => ({ ...block, startsAt: block.startsAt + days * DAY, endsAt: block.endsAt + days * DAY }))
            : [block],
        );
      expect(await told()).toEqual([`${5 + 7 * 24}: null`, '7: null']);
    });

    it('takes no appointment for a plan because it has the number of an old copy', async () => {
      plan('e1', 'Our dinner', 3, id);
      await copies.run();
      Object.assign(entry('Our dinner'), { title: 'Flight', byApp: false });
      expect(await told()).toEqual(['3: Flight']);
    });
  });

  it('looks again when somebody comes back, but not all the time', async () => {
    const { id } = await sharedProject();
    choose(id, { availabilityCalendarIds: ['work'] });
    const looks = () => calendar.calls.filter((call) => call === 'busy').length;
    await copies.run();
    await copies.run();
    expect(looks()).toBe(1);
    // They may have been in their calendar app.
    calendar.busyTimes = [meeting('m1', 2)];
    await copies.run({ returning: true });
    expect(looks()).toBe(2);
    expect(published(id)).toHaveLength(1);
  });

  it('takes everything back when it is switched off, and only one’s own', async () => {
    const { id } = await sharedProject();
    calendar.busyTimes = [meeting('m1', 2)];
    choose(id, { availabilityCalendarIds: ['work'] });
    await copies.run();
    projects.edit(id, 'busyBlocks', [{ id: 'theirs', ownerId: 'somebody else', startsAt: Date.now(), endsAt: Date.now() + DAY }]);
    choose(id, { availabilityCalendarIds: [] });
    await copies.run();
    expect(published(id).map((block) => block.id)).toEqual(['theirs']);
  });

  it('keeps what was published when the calendar cannot be read', async () => {
    const { id } = await sharedProject();
    calendar.busyTimes = [meeting('m1', 2)];
    choose(id, { availabilityCalendarIds: ['work'] });
    await copies.run();
    calendar.busy = async () => {
      throw new Error('locked');
    };
    choose(id, { shareBusyTitles: true });
    await copies.run();
    expect(published(id)).toHaveLength(1);
  });

  it('takes everything back when the phone’s settings no longer allow Mandalina to look', async () => {
    const { id } = await sharedProject();
    calendar.busyTimes = [meeting('m1', 2)];
    choose(id, { availabilityCalendarIds: ['work'], shareBusyTitles: true });
    await copies.run();
    expect(published(id)).toHaveLength(1);

    // A phone closes an app whose permissions change.
    calendar.mayUse = false;
    copies = new DeviceCopies(projects, { calendar, reminders });
    await copies.run();
    expect(published(id)).toEqual([]);

    calendar.mayUse = true;
    await copies.run();
    expect(published(id)).toHaveLength(1);
  });

  describe('on a new phone, set up from a backup', () => {
    let id: string;

    beforeEach(async () => {
      ({ id } = await sharedProject());
      calendar.busyTimes = [meeting('m1', 2)];
      choose(id, { availabilityCalendarIds: ['work'] });
      await copies.run();
      // The app starts anew there, and nobody has been asked yet.
      calendar.mayUse = false;
      calendar.saidNo = false;
      copies = new DeviceCopies(projects, { calendar, reminders });
      await copies.run();
    });
    afterEach(() => void vi.useRealTimers());

    it('says so, and leaves what the old one has published for a while', async () => {
      expect(copies.trouble(id, 'busy')).toBe('permission');
      expect(published(id)).toHaveLength(1);

      calendar.mayUse = true;
      calendar.calendars = ['its own'];
      await copies.run({ returning: true });
      expect(copies.trouble(id, 'busy')).toBe('gone');
      expect(published(id)).toHaveLength(1);

      choose(id, { availabilityCalendarIds: [] });
      await copies.run();
      expect(copies.trouble(id, 'busy')).toBeNull();
      expect(published(id)).toEqual([]);
    });

    it('does not let the others rely on it for good', async () => {
      calendar.busyTimes = [];
      projects.edit(id, 'busyBlocks', [{ ...published(id)[0]!, endsAt: Date.now() + 30 * DAY }]);
      vi.setSystemTime(Date.now() + 1.5 * DAY);
      await copies.run({ returning: true });
      expect(published(id)).toHaveLength(1);
      vi.setSystemTime(Date.now() + DAY);
      // The app may have been closed in the meantime.
      projects.flush();
      await openApp();
      await copies.run();
      expect(published(id)).toEqual([]);
      expect(copies.trouble(id, 'busy')).toBe('permission');
    });

    it('goes on with the calendar that has the same name', async () => {
      calendar.mayUse = true;
      calendar.calendars = [['new-home', 'home'], ['new-work', 'work']];
      calendar.busyTimes = [{ ...meeting('m2', 5), sourceCalendarId: 'new-work' }];
      await copies.run({ returning: true });
      expect(copies.trouble(id, 'busy')).toBeNull();
      expect(projects.get(id)!.phone.settings.availabilityCalendarIds).toEqual(['new-work']);
      expect(published(id).map((block) => block.externalId)).toEqual(['m2']);
    });

    it('says so too if only one of several is missing, and sends the rest', async () => {
      calendar.mayUse = true;
      choose(id, { availabilityCalendarIds: ['work', 'home'] });
      calendar.busyTimes = [meeting('m1', 2), { ...meeting('h1', 4), sourceCalendarId: 'home' }];
      await copies.run();
      expect(copies.trouble(id, 'busy')).toBeNull();
      expect(published(id)).toHaveLength(2);

      calendar.calendars = ['home'];
      calendar.busyTimes = [{ ...meeting('h2', 6), sourceCalendarId: 'home' }];
      const known = () => published(id).map((block) => block.externalId).sort();
      await copies.run({ returning: true });
      expect(copies.trouble(id, 'busy')).toBe('gone');
      expect(known()).toEqual(['h2', 'm1']);
      vi.setSystemTime(Date.now() + 2.5 * DAY);
      calendar.busyTimes = [{ ...meeting('h2', 6), sourceCalendarId: 'home' }];
      await copies.run({ returning: true });
      expect(known()).toEqual(['h2']);
    });
  });

  it('stays on the phone for a project nobody else is in', async () => {
    choose(projects.personal.id, { availabilityCalendarIds: ['work'] });
    calendar.busyTimes = [meeting('m1', 2)];
    await copies.run();
    expect(calendar.calls).not.toContain('busy');
    expect(published(projects.personal.id)).toEqual([]);
  });
});
