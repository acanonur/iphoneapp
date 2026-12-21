import { describe, expect, it } from 'vitest';
import { pendingCalendarWork, pendingReminderWork, type DeviceCopy } from '../src/calendarWork.js';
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

const here = { calendarId: 'home', now: NOW };

describe('pendingCalendarWork', () => {
  it('asks for plans that have no entry yet, soonest first', () => {
    const work = pendingCalendarWork(
      [event('later', { startsAt: NOW + 5 * DAY }), event('soon'), event('done')],
      [copy('done')],
      here,
    );
    expect(work.write.map((w) => w.event.id)).toEqual(['soon', 'later']);
    expect(work.write.every((w) => w.existing === null)).toBe(true);
    expect(work.remove).toEqual([]);
  });

  it('hands back the existing entry when a plan has been edited', () => {
    const work = pendingCalendarWork([event('dinner', { updatedAt: 200 })], [copy('dinner')], here);
    expect(work.write).toHaveLength(1);
    expect(work.write[0]!.existing!.nativeId).toBe('native-dinner');
  });

  it('has nothing left to do once the edit has been written', () => {
    const work = pendingCalendarWork([event('dinner', { updatedAt: 200 })], [copy('dinner', 200)], here);
    expect(work).toEqual({ write: [], remove: [] });
  });

  it('removes the entry when its plan is deleted, or simply not there any more', () => {
    const work = pendingCalendarWork([event('gone', { deleted: true })], [copy('gone'), copy('never-heard-of')], here);
    expect(work.write).toEqual([]);
    expect(work.remove.map((c) => c.id)).toEqual(['gone', 'never-heard-of']);
  });

  it('does not recreate the past, but does not tidy it away either', () => {
    const old = event('old', { startsAt: NOW - 30 * DAY, endsAt: NOW - 30 * DAY + HOUR });
    expect(pendingCalendarWork([old], [], here).write).toEqual([]);
    expect(pendingCalendarWork([old], [copy('old', 1)], here)).toEqual({ write: [], remove: [] });
  });

  it('moves the entries when another calendar is chosen, but leaves what is long over', () => {
    const old = event('old', { startsAt: NOW - 30 * DAY, endsAt: NOW - 30 * DAY + HOUR });
    const work = pendingCalendarWork([event('dinner'), old], [copy('dinner'), copy('old')], {
      ...here,
      calendarId: 'work',
    });
    expect(work.write.map((w) => [w.event.id, w.existing])).toEqual([['dinner', null]]);
    expect(work.remove).toEqual([copy('dinner')]);

    // Once it is written there, both places are as they should be.
    const moved = { ...copy('dinner'), nativeId: 'native-2', place: 'work' };
    expect(pendingCalendarWork([event('dinner'), old], [moved, copy('old')], { ...here, calendarId: 'work' })).toEqual({
      write: [],
      remove: [],
    });
  });

  it('works in batches', () => {
    const events = Array.from({ length: 10 }, (_, i) => event(`e${i}`, { startsAt: NOW + i * HOUR }));
    expect(pendingCalendarWork(events, [], { ...here, limit: 3 }).write.map((w) => w.event.id)).toEqual([
      'e0',
      'e1',
      'e2',
    ]);
  });
});

describe('pendingReminderWork', () => {
  const task = (id: string, partial: Partial<TaskItem> = {}): TaskItem => ({
    id, spaceId: 's', rev: 0, updatedAt: 100, deleted: false, createdBy: 'me', title: id, notes: null,
    dueAt: null, deferAt: null, assigneeId: null, done: false, doneAt: null, doneBy: null, category: null,
    priority: 0, position: 0, ...partial,
  });

  it('writes what is new or has changed, and leaves the rest to the Reminders app', () => {
    const copies = ['same', 'edited', 'ticked', 'gone'].map((id) => copy(id));
    const work = pendingReminderWork(
      [
        task('new'),
        task('same'),
        task('edited', { updatedAt: 200 }),
        task('ticked', { updatedAt: 200, done: true }),
        task('done before it was ever copied', { done: true }),
        task('gone', { deleted: true, updatedAt: 200 }),
      ],
      copies,
    );
    expect(work.map((w) => [w.task.id, w.existing?.nativeId ?? null])).toEqual([
      ['new', null],
      ['edited', 'native-edited'],
      ['ticked', 'native-ticked'],
    ]);
  });
});
