import { describe, expect, it } from 'vitest';
import {
  alarmOffset,
  fromNativeTimes,
  pendingCalendarWork,
  pendingReminderWork,
  planHere,
  toNativeTimes,
  type DeviceCopy,
} from '../src/calendarWork.js';
import type { EventItem, TaskItem } from '../src/types.js';

const NOW = Date.UTC(2026, 11, 21, 12);
const HOUR = 3600_000;
const DAY = 24 * HOUR;

function event(id: string, partial: Partial<EventItem> = {}): EventItem {
  return {
    id,
    spaceId: 's',
    rev: 0,
    updatedAt: 100,
    deleted: false,
    createdBy: 'me',
    title: id,
    notes: null,
    location: null,
    startsAt: NOW + DAY,
    endsAt: NOW + DAY + HOUR,
    allDay: false,
    timezone: null,
    reminderMinutes: null,
    color: null,
    calendarSet: null,
    ...partial,
  };
}

const copy = (id: string, version = 100): DeviceCopy => ({ id, nativeId: `native-${id}`, place: 'home', version });

describe('pendingCalendarWork', () => {
  const HALF_AN_HOUR = { defaultReminderMinutes: 30 };
  const entry = (id: string, version = 100): DeviceCopy => ({ ...copy(id, version), alarm: 30 });
  const work = (events: EventItem[], copies: DeviceCopy[] = [], calendarId = 'home') =>
    pendingCalendarWork(events, copies, calendarId, HALF_AN_HOUR, NOW);

  it('asks for plans that have no entry yet, soonest first', () => {
    const { write, remove } = work(
      [event('later', { startsAt: NOW + 5 * DAY }), event('soon'), event('done')],
      [entry('done')],
    );
    expect(write.map((w) => [w.record.id, w.existing])).toEqual([['soon', null], ['later', null]]);
    expect(remove).toEqual([]);
  });

  it('hands back the existing entry when a plan has been edited', () => {
    const edited = event('dinner', { updatedAt: 200 });
    expect(work([edited], [entry('dinner')]).write).toEqual([
      { record: edited, existing: entry('dinner'), note: { id: 'dinner', place: 'home', version: 200, alarm: 30 } },
    ]);
    expect(work([edited], [entry('dinner', 200)])).toEqual({ write: [], remove: [] });
  });

  it('writes an entry again when its owner wants another alarm, unless the plan has its own', () => {
    const plans = [event('dinner'), event('flight', { reminderMinutes: 120 })];
    const entries = [entry('dinner'), { ...entry('flight'), alarm: 120 }];
    const written = (defaultReminderMinutes: number | null) =>
      pendingCalendarWork(plans, entries, 'home', { defaultReminderMinutes }, NOW).write.map(({ note }) => [note.id, note.alarm]);
    expect(written(30)).toEqual([]);
    expect(written(1440)).toEqual([['dinner', 1440]]);
    expect(written(null)).toEqual([['dinner', null]]);
  });

  it('removes the entry when its plan is deleted, or simply not there any more', () => {
    const { write, remove } = work([event('gone', { deleted: true })], [entry('gone'), entry('never-heard-of')]);
    expect(write).toEqual([]);
    expect(remove.map((c) => c.id)).toEqual(['gone', 'never-heard-of']);
  });

  it('does not recreate the past, but does not tidy it away either', () => {
    const old = event('old', { startsAt: NOW - 30 * DAY, endsAt: NOW - 30 * DAY + HOUR });
    expect(work([old]).write).toEqual([]);
    expect(work([old], [entry('old', 1)])).toEqual({ write: [], remove: [] });
  });

  it('moves the entries when another calendar is chosen, but leaves what is long over', () => {
    const old = event('old', { startsAt: NOW - 30 * DAY, endsAt: NOW - 30 * DAY + HOUR });
    const { write, remove } = work([event('dinner'), old], [entry('dinner'), entry('old')], 'work');
    expect(write.map((w) => [w.record.id, w.existing])).toEqual([['dinner', null]]);
    expect(remove).toEqual([entry('dinner')]);

    // Once it is written there, both places are as they should be.
    const moved = { ...entry('dinner'), nativeId: 'native-2', place: 'work' };
    expect(work([event('dinner'), old], [moved, entry('old')], 'work')).toEqual({ write: [], remove: [] });
  });
});

describe('pendingReminderWork', () => {
  const task = (id: string, partial: Partial<TaskItem> = {}): TaskItem => ({
    id, spaceId: 's', rev: 0, updatedAt: 100, deleted: false, createdBy: 'me', title: id, notes: null,
    dueAt: null, deferAt: null, assigneeId: null, done: false, doneAt: null, doneBy: null, category: null,
    priority: 0, position: 0, ...partial,
  });

  it('writes what is new or has changed, and leaves the rest to the Reminders app', () => {
    const { write, remove } = pendingReminderWork(
      [
        task('new'),
        task('same'),
        task('edited', { updatedAt: 200 }),
        task('ticked', { updatedAt: 200, done: true }),
        task('done before it was ever copied', { done: true }),
      ],
      ['same', 'edited', 'ticked', 'gone'].map((id) => copy(id)),
      'home',
    );
    expect(write.map((w) => [w.record.id, w.existing?.nativeId ?? null])).toEqual([
      ['new', null],
      ['edited', 'native-edited'],
      ['ticked', 'native-ticked'],
    ]);
    expect(remove.map((c) => c.id)).toEqual(['gone']);
  });

  it('moves what is still open when another list is chosen', () => {
    const { write, remove } = pendingReminderWork(
      [task('open'), task('done', { done: true })],
      [copy('open'), copy('done')],
      'another',
    );
    expect(write.map((w) => [w.record.id, w.existing])).toEqual([['open', null]]);
    expect(remove).toEqual([copy('open')]);
  });
});

describe('whole days in the phone\u2019s calendar', () => {
  const midnight = new Date(2026, 11, 24).getTime();
  const christmasEve = { startsAt: midnight, endsAt: midnight + DAY, allDay: true };

  it('leaves plans with a time as they are', () => {
    const dinner = { startsAt: NOW, endsAt: NOW + HOUR, allDay: false };
    expect(toNativeTimes(dinner, 'ios')).toEqual({ startsAt: NOW, endsAt: NOW + HOUR });
    expect(toNativeTimes(dinner, 'android')).toEqual({ startsAt: NOW, endsAt: NOW + HOUR });
  });

  it('ends on the day itself for iOS, so that one day does not become two', () => {
    const { startsAt, endsAt } = toNativeTimes(christmasEve, 'ios');
    expect(startsAt).toBe(midnight);
    expect(new Date(endsAt).getDate()).toBe(24);
  });

  it('is in UTC for Android, so that it stays on its day east and west of Greenwich', () => {
    const native = toNativeTimes(christmasEve, 'android');
    expect(new Date(native.startsAt).toISOString()).toBe('2026-12-24T00:00:00.000Z');
    expect(new Date(native.endsAt).toISOString()).toBe('2026-12-25T00:00:00.000Z');
    expect(fromNativeTimes({ ...native, allDay: true }, 'android')).toEqual({
      startsAt: christmasEve.startsAt,
      endsAt: christmasEve.endsAt,
    });
  });

  it('rings before a plan with a time, but not in the middle of the night before a whole day', () => {
    const settings = { defaultReminderMinutes: 30 };
    const timed = { allDay: false, reminderMinutes: null };
    expect(alarmOffset(timed, settings, 'ios')).toBe(-30);
    expect(alarmOffset({ ...timed, reminderMinutes: 0 }, settings, 'ios')).toBe(-0);
    expect(alarmOffset({ ...timed, reminderMinutes: 60 }, settings, 'android')).toBe(-60);
    expect(alarmOffset(timed, { defaultReminderMinutes: null }, 'ios')).toBeNull();
    const birthday = { ...timed, allDay: true };
    expect(alarmOffset(birthday, settings, 'ios')).toBe(9 * 60);
    expect(alarmOffset(birthday, settings, 'android')).toBeNull();
    expect(alarmOffset(birthday, { defaultReminderMinutes: null }, 'ios')).toBeNull();
    // A day before is at nine as well.
    expect(alarmOffset(birthday, { defaultReminderMinutes: 1440 }, 'ios')).toBe(-15 * 60);
    expect(alarmOffset(birthday, { defaultReminderMinutes: 1440 }, 'android')).toBe(-15 * 60);
  });

  it('is on the same date for somebody in another time zone', () => {
    const inIstanbul = {
      startsAt: Date.UTC(2026, 11, 23, 21),
      endsAt: Date.UTC(2026, 11, 24, 21),
      allDay: true,
    };
    const inAuckland = { ...inIstanbul, startsAt: Date.UTC(2026, 11, 23, 11), endsAt: Date.UTC(2026, 11, 24, 11) };
    const inHonolulu = { ...inIstanbul, startsAt: Date.UTC(2026, 11, 24, 10), endsAt: Date.UTC(2026, 11, 25, 10) };
    for (const plan of [inIstanbul, inAuckland, inHonolulu, christmasEve]) {
      expect(planHere(plan)).toEqual({ ...christmasEve, endsAt: new Date(2026, 11, 25).getTime() });
      expect(new Date(toNativeTimes(plan, 'ios').startsAt).getDate()).toBe(24);
      expect(new Date(toNativeTimes(plan, 'android').startsAt).toISOString()).toBe('2026-12-24T00:00:00.000Z');
    }
    const call = { startsAt: NOW, endsAt: NOW + HOUR, allDay: false };
    expect(planHere(call)).toBe(call);
  });
});
