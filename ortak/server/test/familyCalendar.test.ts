/**
 * Several phones that copy their shared plans into one and the same calendar.
 *
 * The phones and the server are the real code. The calendar account they are
 * all signed in to is not: what a phone writes into it reaches the others when
 * a test says so, because it takes a moment in life as well.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { CalendarSettings } from '../../shared/src/calendarWork.js';
import { ProjectClient } from '../../shared/src/client.js';
import {
  DeviceCopies,
  type CopyTarget,
  type FoundEntry,
  type PhoneCalendar,
  type Place,
} from '../../shared/src/deviceCopies.js';
import { Documents } from '../../shared/src/documents.js';
import { Projects } from '../../shared/src/projects.js';
import type { EventItem, TaskItem } from '../../shared/src/types.js';
import { Folder } from '../../shared/test/folder.js';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const HOUR = 3600_000;

interface Entry {
  place: string;
  title: string;
  at: number | null;
  done: boolean;
}

interface Account<T extends EventItem | TaskItem> {
  phones: SharedApp<T>[];
  /** What has been taken out stays out, even if another phone changes it afterwards. */
  removed: Set<string>;
}

/** One phone's view of an account: its own changes at once, the others' later. */
class SharedApp<T extends EventItem | TaskItem> implements CopyTarget<T> {
  readonly entries = new Map<string, Entry>();
  unsent: [id: string, entry: Entry | null][] = [];
  private static nextId = 0;

  constructor(private readonly account: Account<T>) {
    account.phones.push(this);
  }

  allowed = async (): Promise<boolean> => true;
  places = async (): Promise<Place[]> =>
    ['family', 'own'].map((name) => ({ id: name, name, writable: true, hidden: false }));
  refused = async (): Promise<boolean> => false;
  busy = async (): Promise<[]> => [];

  async ours(place: string): Promise<FoundEntry[]> {
    return [...this.entries]
      .filter(([, entry]) => entry.place === place)
      .map(([nativeId, { title, at, done }]) => ({ nativeId, title, at, done }));
  }

  async create(place: string, record: T, _settings: CalendarSettings): Promise<string> {
    const id = `entry-${++SharedApp.nextId}`;
    this.put(id, { place, ...describeRecord(record) });
    return id;
  }

  async update(id: string, record: T): Promise<boolean> {
    const before = this.entries.get(id);
    if (before) this.put(id, { ...before, ...describeRecord(record) });
    return before !== undefined;
  }

  async remove(id: string): Promise<void> {
    if (!this.entries.has(id)) throw new Error('No such entry.');
    this.put(id, null);
  }

  /** By this phone, or by its owner in the calendar app. */
  put(id: string, entry: Entry | null): void {
    this.apply(id, entry);
    this.unsent.push([id, entry]);
  }

  private apply(id: string, entry: Entry | null): void {
    if (entry) this.entries.set(id, entry);
    else this.entries.delete(id);
  }

  /** What this phone has changed reaches the others. */
  send(): void {
    const { phones, removed } = this.account;
    for (const [id, entry] of this.unsent.splice(0)) {
      if (!entry) removed.add(id);
      for (const phone of phones) phone.apply(id, removed.has(id) ? null : entry);
    }
  }

  shows(place = 'family'): string[] {
    return [...this.entries.values()]
      .filter((entry) => entry.place === place)
      .map((entry) => `${entry.title}${entry.done ? ' (done)' : ''}`)
      .sort();
  }
}

const describeRecord = (record: EventItem | TaskItem) =>
  'startsAt' in record
    ? { title: record.title, at: record.startsAt, done: false }
    : { title: record.title, at: record.dueAt, done: record.done };

class Phone {
  projects!: Projects;
  copies!: DeviceCopies;
  /** The project they are all in. */
  home = '';
  /** Holds up what the server says. */
  slowly: Promise<void> | null = null;

  constructor(
    readonly name: string,
    readonly calendar: SharedApp<EventItem> & PhoneCalendar,
    readonly reminders: SharedApp<TaskItem>,
  ) {}

  async open(): Promise<this> {
    const phone = this;
    let nextId = 0;
    this.projects = new Projects({
      documents: new Documents(new Folder()),
      newId: (prefix = 'id') => `${prefix}-${this.name}-${++nextId}`,
      connect: (serverUrl, token) =>
        new (class extends ProjectClient {
          override async pull(...args: Parameters<ProjectClient['pull']>) {
            const answer = await super.pull(...args);
            await phone.slowly;
            return answer;
          }
        })(serverUrl, token),
      syncDelayMs: 3600_000,
    });
    await this.projects.open();
    this.copies = new DeviceCopies(this.projects, { calendar: this.calendar, reminders: this.reminders });
    return this;
  }

  get project() {
    return this.projects.get(this.home)!;
  }

  copyInto(calendarId: string | null, reminderListId: string | null = null): void {
    const settings = { ...this.project.phone.settings, calendarId, reminderListId };
    this.projects.setOnThisPhone(this.home, { settings });
  }

  plan(id: string, title: string, inHours = 24): void {
    const startsAt = Date.now() + inHours * HOUR;
    this.projects.edit(this.home, 'events', [
      { id, title, startsAt, endsAt: startsAt + HOUR, allDay: false, reminderMinutes: null },
    ]);
  }

  sync = (): Promise<void> => this.projects.sync(this.home);

  /** What happens on the phone when somebody comes back to Mandalina. */
  async lookAt(): Promise<void> {
    await this.sync();
    await this.copies.run({ returning: true });
    this.calendar.send();
    this.reminders.send();
  }

  /** As in mobile/src/calendar/useDeviceCopies.ts. */
  async leave(): Promise<void> {
    const last = await this.projects.leave(this.home, false);
    await this.copies.takeOut(last!);
    this.calendar.send();
  }
}

let app: App;
let url = '';

beforeEach(async () => {
  app = buildApp(loadConfig({ DB_PATH: ':memory:', LINK_PREVIEWS: 'false' } as never));
  await app.fastify.listen({ port: 0, host: '127.0.0.1' });
  url = `http://127.0.0.1:${(app.fastify.server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await app.close();
});

const account = <T extends EventItem | TaskItem>(): Account<T> => ({ phones: [], removed: new Set() });

/** People in one project whose phones all copy it into the family calendar. */
async function household(...names: string[]): Promise<Phone[]> {
  const calendars = account<EventItem>();
  const lists = account<TaskItem>();
  const phones: Phone[] = [];
  for (const name of names) {
    const phone = await new Phone(name, new SharedApp(calendars), new SharedApp(lists)).open();
    const [first] = phones;
    if (first) {
      const { inviteCode } = first.project.share!;
      phone.home = (await phone.projects.join({ serverUrl: url, inviteCode, userName: name })).id;
    } else {
      phone.home = phone.projects.start('Home').id;
      await phone.projects.share(phone.home, { serverUrl: url, userName: name });
    }
    phone.copyInto('family');
    phones.push(phone);
  }
  for (const phone of phones) await phone.sync();
  return phones;
}

/** Somebody adds plans, and all of them write before they see the others' entries. */
async function atOnce(phones: Phone[], add: () => void): Promise<void> {
  add();
  for (const phone of [...phones, ...phones]) await phone.sync();
  for (const phone of phones) await phone.copies.run();
  for (const phone of phones) phone.calendar.send();
}

const later = (hours: number): void => {
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + hours * HOUR);
};

describe('one calendar for a family', () => {
  it('has a plan twice if two phones wrote it at once, but not for long', async () => {
    const [ada, ben] = (await household('Ada', 'Ben')) as [Phone, Phone];
    await atOnce([ada, ben], () => {
      ada.plan('e1', 'Dinner');
      ada.plan('e2', 'Flight', 48);
    });
    expect(ada.calendar.shows()).toEqual(['Dinner', 'Dinner', 'Flight', 'Flight']);

    await ada.lookAt();
    expect(ada.calendar.shows()).toHaveLength(4);
    await ben.lookAt();
    expect(ada.calendar.shows()).toEqual(['Dinner', 'Flight']);

    // From now on they look after the same entry.
    ben.projects.edit(ben.home, 'events', [{ id: 'e1', title: 'Dinner at eight' }]);
    await ben.lookAt();
    await ada.lookAt();
    expect(ben.calendar.shows()).toEqual(['Dinner at eight', 'Flight']);
    ada.projects.edit(ada.home, 'events', [], ['e1']);
    await ada.lookAt();
    await ben.lookAt();
    expect(ben.calendar.shows()).toEqual(['Flight']);
  });

  it('keeps the plans of a project that one of them leaves, or copies somewhere else', async () => {
    const [ada, ben, cem] = (await household('Ada', 'Ben', 'Cem')) as [Phone, Phone, Phone];
    ada.plan('e1', 'Dinner');
    for (const phone of [ada, ben, cem]) await phone.lookAt();
    expect(ada.calendar.shows()).toEqual(['Dinner']);

    await ben.leave();
    expect(ada.calendar.shows()).toEqual(['Dinner']);

    cem.copyInto('own');
    await cem.lookAt();
    expect(ada.calendar.shows()).toEqual(['Dinner']);
    expect(cem.calendar.shows('own')).toEqual(['Dinner']);
  });

  it('gets a plan back whose entry has left with somebody else', async () => {
    const [ada, ben] = (await household('Ada', 'Ben')) as [Phone, Phone];
    ada.plan('e1', 'Dinner');
    await ada.lookAt();
    await ben.lookAt();

    await ada.leave();
    expect(ben.calendar.shows()).toEqual([]);
    await ben.lookAt();
    expect(ben.calendar.shows()).toEqual(['Dinner']);

    // It is Ben's own now. If he takes it out himself, he means it.
    const [id] = ben.calendar.entries.keys();
    ben.calendar.put(id!, null);
    await ben.lookAt();
    expect(ben.calendar.shows()).toEqual([]);
  });

  it('does not lose a plan because two of them make way for each other', async () => {
    const [ada, ben, cem] = (await household('Ada', 'Ben', 'Cem')) as [Phone, Phone, Phone];
    ada.copyInto(null);
    await atOnce([ada, ben, cem], () => ada.plan('e1', 'Dinner'));
    expect(ada.calendar.shows()).toEqual(['Dinner', 'Dinner']);

    // Both look at the same moment, and see the same two entries.
    for (const phone of [ben, cem]) await phone.copies.run({ returning: true });
    for (const phone of [ben, cem]) phone.calendar.send();
    expect(ada.calendar.shows()).toEqual(['Dinner']);

    // However it went, it is there once in the end.
    later(1);
    for (let round = 0; round < 3; round++) {
      await ben.lookAt();
      await cem.lookAt();
      expect(ada.calendar.shows()).toEqual(['Dinner']);
    }
  });

  it('comes to one entry for each plan, whoever looks when', async () => {
    const phones = await household('Ada', 'Ben', 'Cem');
    const [ada, ben, cem] = phones as [Phone, Phone, Phone];
    await atOnce(phones, () => {
      ada.plan('e1', 'Dinner');
      ben.plan('e2', 'Flight', 48);
      cem.plan('e3', 'Dentist', 72);
      cem.plan('e4', 'Dentist', 96);
    });
    expect(ada.calendar.shows()).toHaveLength(12);

    // The worst case: nobody sees what the others do until all have looked.
    for (let round = 0; round < 4; round++) {
      later(1);
      for (const phone of phones) await phone.sync();
      for (const phone of phones) await phone.copies.run({ returning: true });
      for (const phone of phones) phone.calendar.send();
    }
    for (const phone of phones) {
      expect(phone.calendar.shows()).toEqual(['Dentist', 'Dentist', 'Dinner', 'Flight']);
      const followed = phone.project.phone.calendarCopies.map((copy) => copy.nativeId);
      expect(followed.sort()).toEqual([...phone.calendar.entries.keys()].sort());
    }
  });

  describe('after one of them was taken out of the project', () => {
    let ada: Phone;
    let ben: Phone;

    beforeEach(async () => {
      [ada, ben] = (await household('Ada', 'Ben')) as [Phone, Phone];
      ada.plan('e1', 'Dinner');
      ada.plan('e2', 'Flight', 48);
      ada.plan('e3', 'School play', 72);
      for (const phone of [ada, ben]) await phone.lookAt();
      await ada.projects.removeMember(ada.home, ben.project.user.id);
      await ben.sync();
    });

    const tidyUp = async (title: string): Promise<void> => {
      const plans = Object.values(ben.project.entities.events);
      ben.projects.edit(ben.home, 'events', [], [plans.find((plan) => plan.title === title)!.id]);
      await ben.lookAt();
    };

    it('keeps what the others’ phones wrote, whatever that one does with the copy', async () => {
      await tidyUp('Dinner');
      ben.projects.keepAsOwn(ben.home);
      await tidyUp('Flight');
      // Somewhere else and back, so that the entry has to be found again.
      ben.copyInto('own');
      await ben.lookAt();
      ben.copyInto('family');
      await ben.lookAt();
      await tidyUp('School play');
      expect(ada.calendar.shows()).toEqual(['Dinner', 'Flight', 'School play']);
    });

    it('does not get back what the others have cancelled', async () => {
      ada.projects.edit(ada.home, 'events', [], ['e1']);
      await ada.lookAt();
      await ben.lookAt();
      expect(ada.calendar.shows()).toEqual(['Flight', 'School play']);
    });
  });

  it('leaves nothing behind of a project that was left while it was still being copied', async () => {
    const [ada, ben] = (await household('Ada', 'Ben')) as [Phone, Phone];
    ada.plan('e1', 'Dinner');
    ada.plan('e2', 'Flight', 48);
    await ada.sync();
    await ben.sync();
    await Promise.all([ben.leave(), ben.copies.run()]);
    expect(ben.calendar.shows()).toEqual([]);
  });

  it('works for a shared list in Reminders too, and leaves alone what is ticked off there', async () => {
    const [ada, ben] = (await household('Ada', 'Ben')) as [Phone, Phone];
    for (const phone of [ada, ben]) phone.copyInto(null, 'family');
    ada.projects.edit(ada.home, 'tasks', [{ id: 't1', title: 'Buy stamps', done: false, dueAt: null }]);
    for (const phone of [ada, ben]) await phone.sync();
    for (const phone of [ada, ben]) await phone.copies.run();
    for (const phone of [ada, ben]) phone.reminders.send();
    expect(ada.reminders.shows()).toEqual(['Buy stamps', 'Buy stamps']);
    await ben.lookAt();
    expect(ada.reminders.shows()).toEqual(['Buy stamps']);

    const [[id, entry]] = ben.reminders.entries as unknown as [[string, Entry]];
    ben.reminders.put(id, { ...entry, done: true });
    ben.reminders.send();
    for (const phone of [ben, ada, ben]) await phone.lookAt();
    expect(ada.reminders.shows()).toEqual(['Buy stamps (done)']);
  });
});

it('moves entries to another calendar while the project is only just being shared', async () => {
  const ada = await new Phone('Ada', new SharedApp(account()), new SharedApp(account())).open();
  ada.home = ada.projects.start('Home').id;
  ada.copyInto('family');
  ada.plan('e1', 'Dinner');
  await ada.copies.run();
  let arrive = (): void => undefined;
  ada.slowly = new Promise((resolve) => (arrive = resolve));
  await ada.projects.share(ada.home, { serverUrl: url, userName: 'Ada' });
  expect(ada.project.share?.rev).toBe(0);

  ada.copyInto('own');
  await ada.copies.run();
  expect([ada.calendar.shows('family'), ada.calendar.shows('own')]).toEqual([[], ['Dinner']]);
  arrive();
  await ada.sync();
});

it('keeps the entries of a project while it is on its way back', async () => {
  const [ada, ben] = (await household('Ada', 'Ben')) as [Phone, Phone];
  ada.copyInto(null);
  ada.plan('e1', 'Dinner');
  await ada.sync();
  await ben.lookAt();
  await ada.projects.removeMember(ada.home, ben.project.user.id);
  await ben.sync();

  let arrive = (): void => undefined;
  ben.slowly = new Promise((resolve) => (arrive = resolve));
  const { inviteCode } = ada.project.share!;
  const back = ben.projects.join({ serverUrl: url, inviteCode, userName: 'Ben' });
  await vi.waitFor(() => expect(ben.project.share?.rev).toBe(0));
  await ben.copies.run({ returning: true });
  expect(ben.calendar.shows()).toEqual(['Dinner']);

  arrive();
  await back;
  await ben.lookAt();
  expect(ben.calendar.shows()).toEqual(['Dinner']);
});
