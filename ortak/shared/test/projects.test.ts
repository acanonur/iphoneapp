import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Documents } from '../src/documents.js';
import { Projects, pendingCount, type LegacyState, type Project } from '../src/projects.js';
import type { EntityKind } from '../src/types.js';
import { Folder } from './folder.js';

/**
 * One phone on its own. What happens between phones is tested against the real
 * servers; see phonesContract.ts in the server's tests.
 */

let folder: Folder;
let phone: Projects;
let nextId = 0;

async function open(legacy?: LegacyState): Promise<Projects> {
  const projects = new Projects({
    documents: new Documents(folder),
    newId: (prefix = 'id') => `${prefix}-${++nextId}`,
    connect: () => {
      throw new Error('nothing on its own phone should need a connection');
    },
  });
  await projects.open(legacy);
  return projects;
}

const DAY = 24 * 3600_000;
const plan = (id: string, title: string, inDays = 1) => ({
  id, title, startsAt: Date.now() + inDays * DAY, endsAt: Date.now() + inDays * DAY + 3600_000, allDay: false,
});
const task = (id: string, title: string, more = {}) => ({ id, title, done: false, assigneeId: null, doneBy: null, ...more });
const titles = (project: Project, kind: EntityKind) =>
  Object.values(project.entities[kind]).map((row) => row.title ?? row.name).sort();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-05-01T10:00:00Z') });
  folder = new Folder();
  phone = await open();
});
afterEach(() => {
  phone.flush();
  vi.useRealTimers();
});

describe('opening the app', () => {
  it('is ready to use at once, with nothing asked', () => {
    expect(phone.active).toMatchObject({ name: 'Personal', personal: true, share: null });
    phone.edit(phone.active.id, 'tasks', [task('t1', 'Buy stamps')]);
    phone.edit(phone.active.id, 'events', [plan('e1', 'Dentist')]);
    expect(titles(phone.active, 'tasks')).toEqual(['Buy stamps']);
    expect(titles(phone.active, 'events')).toEqual(['Dentist']);
    expect(pendingCount(phone.active)).toBe(0);
  });

  it('finds everything where it was left', async () => {
    phone.edit(phone.active.id, 'tasks', [task('t1', 'Buy stamps')]);
    const wedding = phone.start('Wedding');
    phone.edit(wedding.id, 'notes', [{ id: 'n1', title: 'Guests' }]);
    vi.advanceTimersByTime(1000);

    phone = await open();
    expect(phone.all.map((p) => p.name)).toEqual(['Personal', 'Wedding']);
    expect(phone.active.name).toBe('Wedding');
    expect(titles(phone.active, 'notes')).toEqual(['Guests']);
    expect(titles(phone.personal, 'tasks')).toEqual(['Buy stamps']);
  });

  it('saves on the way to the background without waiting', async () => {
    phone.edit(phone.active.id, 'tasks', [task('t1', 'Buy stamps')]);
    phone.flush();
    phone = await open();
    expect(titles(phone.active, 'tasks')).toEqual(['Buy stamps']);
  });

  it('says so when the phone is full, and saves as soon as there is room', async () => {
    folder.space = 10;
    phone.edit(phone.active.id, 'tasks', [task('t1', 'Buy stamps')]);
    vi.advanceTimersByTime(1000);
    expect(phone.saveFailed).toBe(true);

    folder.space = Infinity;
    vi.advanceTimersByTime(10_000);
    expect(phone.saveFailed).toBe(false);
    phone = await open();
    expect(titles(phone.active, 'tasks')).toEqual(['Buy stamps']);
  });

  it('can be tried again when the storage would not open', async () => {
    const wedding = phone.start('Wedding');
    const stubborn = new Projects({
      documents: new Documents(
        Object.assign(Object.create(folder) as Folder, {
          list: vi.fn(folder.list).mockImplementationOnce(() => {
            throw new Error('locked');
          }),
        }),
      ),
      newId: (prefix = 'id') => `${prefix}-${++nextId}`,
    });
    await expect(stubborn.open()).rejects.toThrow('locked');
    await stubborn.open();
    expect(stubborn.all.map((p) => p.name)).toEqual(['Personal', 'Wedding']);
    expect(stubborn.active.id).toBe(wedding.id);
  });

  it('leaves a project it cannot read alone, and still opens', async () => {
    const wedding = phone.start('Wedding');
    phone.flush();
    for (const name of folder.list()) {
      if (name.startsWith(`project-${wedding.id}.`)) folder.contents.set(name, '{"broken');
    }
    phone = await open();
    expect(phone.unreadable).toBe(1);
    expect(phone.all.map((p) => p.name)).toEqual(['Personal']);
    expect(folder.list().some((name) => name.startsWith(`project-${wedding.id}.`))).toBe(true);
  });

  it('does not half read what a newer version of the app wrote', async () => {
    const wedding = phone.start('Wedding');
    folder.contents.set(`project-${wedding.id}.99.json`, JSON.stringify({ ...wedding, format: 2 }));
    phone = await open();
    expect(phone.unreadable).toBe(1);
  });
});

describe('editing', () => {
  it('keeps who made a record and when it last changed', () => {
    const { id, user } = phone.active;
    phone.edit(id, 'tasks', [task('t1', 'Buy stamps')]);
    const first = phone.active.entities.tasks.t1!;
    expect(first).toMatchObject({ createdBy: user.id, deleted: false, updatedAt: Date.now() });

    phone.edit(id, 'tasks', [{ id: 't1', title: 'Buy ten stamps' }]);
    const second = phone.active.entities.tasks.t1!;
    expect(second).toMatchObject({ createdBy: user.id, title: 'Buy ten stamps', done: false });
    // Even two edits in the same millisecond have an order.
    expect(second.updatedAt).toBeGreaterThan(first.updatedAt);
  });

  it('leaves nothing behind when something is deleted on a phone of its own', () => {
    const { id } = phone.active;
    phone.edit(id, 'tasks', [task('t1', 'Buy stamps')]);
    phone.edit(id, 'tasks', [], ['t1', 'never existed']);
    expect(phone.active.entities.tasks).toEqual({});
    expect(pendingCount(phone.active)).toBe(0);
  });
});

describe('starting another project', () => {
  it('takes along only what was chosen and is still ahead', () => {
    const { id, user } = phone.personal;
    phone.edit(id, 'events', [plan('soon', 'Flight', 3), plan('past', 'Dentist', -3)]);
    phone.edit(id, 'tasks', [task('t1', 'Pack', { assigneeId: user.id }), task('t2', 'Old', { done: true })]);
    phone.edit(id, 'notes', [{ id: 'n1', title: 'Diary', linkedEventId: null }]);
    phone.setOnThisPhone(id, {
      calendarCopies: [
        { id: 'soon', nativeId: 'x1', place: 'home', version: 1 },
        { id: 'past', nativeId: 'x2', place: 'home', version: 1 },
      ],
      reminderCopies: [
        { id: 't1', nativeId: 'r1', place: 'list', version: 1 },
        { id: 't2', nativeId: 'r2', place: 'list', version: 1 },
      ],
    });

    const holiday = phone.start('Holiday', { userName: 'Ada', bring: ['plans', 'todos'] });
    expect(phone.active.id).toBe(holiday.id);
    expect(titles(holiday, 'events')).toEqual(['Flight']);
    expect(holiday.entities.tasks.t1).toMatchObject({ assigneeId: holiday.user.id, createdBy: holiday.user.id });
    expect(holiday.user.name).toBe('Ada');
    // The entry in the phone's calendar now belongs to the plan's new home.
    expect(holiday.phone.calendarCopies.map((c) => c.nativeId)).toEqual(['x1']);
    expect(holiday.phone.reminderCopies.map((c) => c.nativeId)).toEqual(['r1']);

    expect(titles(phone.personal, 'events')).toEqual(['Dentist']);
    expect(titles(phone.personal, 'tasks')).toEqual(['Old']);
    expect(titles(phone.personal, 'notes')).toEqual(['Diary']);
    expect(phone.personal.phone.calendarCopies.map((c) => c.nativeId)).toEqual(['x2']);
    expect(phone.personal.phone.reminderCopies.map((c) => c.nativeId)).toEqual(['r2']);
  });

  it('moves nothing if the new project cannot be saved', () => {
    phone.edit(phone.personal.id, 'tasks', [task('t1', 'Pack')]);
    phone.flush();
    folder.space = 10;
    expect(() => phone.start('Holiday', { bring: ['todos'] })).toThrow();
    folder.space = Infinity;
    expect(titles(phone.personal, 'tasks')).toEqual(['Pack']);
    expect(phone.all).toHaveLength(1);
  });

  it('copies plans into the same calendar, but keeps quiet about busy times', () => {
    phone.setOnThisPhone(phone.personal.id, {
      settings: { ...phone.personal.phone.settings, calendarId: 'home', availabilityCalendarIds: ['work'], shareBusyTitles: true },
    });
    expect(phone.start('Holiday').phone.settings).toMatchObject({
      calendarId: 'home', availabilityCalendarIds: [], shareBusyTitles: false,
    });
  });

  it('gives a calendar entry to the project its plan is in by the time it is written', () => {
    const entry = (id: string, nativeId = `x-${id}`) => ({ id, nativeId, place: 'home', version: 1 });
    phone.edit(phone.personal.id, 'events', [plan('stays', 'Dentist'), plan('moves', 'Flight'), plan('goes', 'Party')]);
    expect(phone.noteCopies('calendarCopies', [entry('stays'), entry('goes')], [])).toEqual([]);

    // While the phone's calendar is being written to, one plan moves and
    // another is deleted.
    const holiday = phone.start('Holiday');
    phone.edit(holiday.id, 'events', [plan('moves', 'Flight')]);
    phone.edit(phone.personal.id, 'events', [], ['moves', 'goes']);
    const left = phone.noteCopies('calendarCopies', [entry('moves'), entry('goes', 'x-new'), entry('stays', 'x-again')], []);

    expect(left).toEqual([entry('goes', 'x-new')]);
    expect(phone.get(holiday.id)!.phone.calendarCopies).toEqual([entry('moves')]);
    expect(phone.personal.phone.calendarCopies).toEqual([entry('goes'), entry('stays', 'x-again')]);
    phone.noteCopies('calendarCopies', [], [entry('goes')]);
    expect(phone.personal.phone.calendarCopies).toEqual([entry('stays', 'x-again')]);
  });

  it('can be deleted again, unlike Personal', async () => {
    const holiday = phone.start('Holiday');
    phone.edit(holiday.id, 'notes', [{ id: 'n1', title: 'Secret plan' }]);
    phone.edit(holiday.id, 'notes', [{ id: 'n2', title: 'Packing' }]);
    expect(Object.keys(phone.forget(holiday.id)!.entities.notes)).toEqual(['n1', 'n2']);
    expect(phone.active.personal).toBe(true);
    expect(phone.forget(phone.personal.id)).toBeUndefined();
    expect(phone.all).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect([...folder.contents.values()].join()).not.toContain('Secret plan');
    phone = await open();
    expect(phone.all.map((p) => p.name)).toEqual(['Personal']);
  });

  it('asks for a name once and uses it everywhere', async () => {
    phone.start('Holiday', { userName: ' Ada ' });
    expect(phone.userName).toBe('Ada');
    expect(phone.personal.user.name).toBe('Ada');
    expect(phone.start('Wedding').members.map((m) => m.name)).toEqual(['Ada']);
    await phone.renameSelf(phone.active.id, 'Ada L.');
    expect(phone.active.members.map((m) => m.name)).toEqual(['Ada L.']);
    expect(phone.userName).toBe('Ada L.');
  });

  it('remembers which hints were closed', async () => {
    phone.closeHint('share');
    phone.flush();
    phone = await open();
    expect(phone.closedHints).toEqual(['share']);
  });
});

describe('coming from the version with one project', () => {
  const user = { id: 'u1', spaceId: 's1', name: 'Ada', color: '', createdAt: 1 };
  const legacy: LegacyState = {
    serverUrl: 'http://192.168.1.5:8788',
    token: 'secret-token',
    user,
    space: { id: 's1', name: 'Ev', baseCurrency: 'TRY', inviteCode: 'ABCD-2345' },
    members: [user, { ...user, id: 'u2', name: 'Deniz' }],
    entities: {
      tasks: {
        t1: { id: 't1', updatedAt: 5, deleted: false, title: 'Kept' },
        t2: { id: 't2', updatedAt: 5, deleted: true, title: 'Deleted long ago' },
      },
    },
    pending: { tasks: { t3: { id: 't3', updatedAt: 6, deleted: true, title: 'Not sent yet' } } },
    settings: { calendarId: 'home' },
    reminders: { t1: 'r1' },
  };

  it('becomes a project next to the personal one', async () => {
    folder = new Folder();
    phone = await open(legacy);
    expect(phone.all.map((p) => p.name)).toEqual(['Personal', 'Ev']);
    expect(phone.active).toMatchObject({
      name: 'Ev', baseCurrency: 'TRY', user: { id: 'u1' }, share: { token: 'secret-token', rev: 0, features: null },
    });
    expect(phone.active.members).toHaveLength(2);
    expect(titles(phone.active, 'tasks')).toEqual(['Kept']);
    expect(phone.active.pending.tasks).toEqual({ t3: { id: 't3', updatedAt: 6, deleted: true } });
    expect(phone.active.phone).toMatchObject({
      settings: { calendarId: 'home' },
      reminderCopies: [{ id: 't1', nativeId: 'r1' }],
    });
    expect(phone.personal.user.name).toBe('Ada');
    // Already on the phone, so the old copy can go.
    expect((await open()).all).toHaveLength(2);
  });

  it('keeps plans out of the calendar for somebody who had switched that off', async () => {
    folder = new Folder();
    phone = await open({ ...legacy, settings: { calendarId: 'home', autoMirror: false } });
    expect(phone.active.phone.settings.calendarId).toBeNull();
    expect(phone.active.phone.settings).not.toHaveProperty('autoMirror');
  });

  it('happens once, even if the old copy is still there the next time', async () => {
    folder = new Folder();
    await open(legacy);
    phone = await open(legacy);
    expect(phone.all.map((p) => p.name)).toEqual(['Personal', 'Ev']);
  });

  it('ignores a first run that was never finished', async () => {
    folder = new Folder();
    phone = await open({ serverUrl: '', token: null, user: null, space: null });
    expect(phone.all.map((p) => p.name)).toEqual(['Personal']);
  });
});
