import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findFreeSlots } from '../src/availability.js';
import { PhoneArchive } from '../src/chatArchive.js';
import { completeChore, daysUntilDue, type ChoreLike } from '../src/chores.js';
import { parseQuickAdd } from '../src/datetime.js';
import { Documents } from '../src/documents.js';
import { dayStart, deviceOffset, fromWallClock, sameDate, wallClock } from '../src/localTime.js';
import { bucketFor, groupUpcomingByDay } from '../src/planning.js';
import { Folder } from './folder.js';

const DAY = 24 * 3600_000;
const iso = (ms: number): string => new Date(ms).toISOString();

describe('with a fixed offset', () => {
  it('is midnight UTC with none', () => {
    expect(iso(dayStart(Date.UTC(2025, 7, 16, 10), 0))).toBe('2025-08-16T00:00:00.000Z');
  });

  it('follows the local day, not the UTC one', () => {
    // 23:30 UTC is already 01:30 on the 17th in UTC+2; that day began at 22:00 UTC.
    const late = Date.UTC(2025, 7, 16, 23, 30);
    expect(iso(dayStart(late, 120))).toBe('2025-08-16T22:00:00.000Z');
    expect(iso(dayStart(late, 120, 1))).toBe('2025-08-17T22:00:00.000Z');
  });

  it('keeps a date that began earlier or later somewhere else', () => {
    const christmasEve = Date.UTC(2026, 11, 24);
    // Honolulu, New York, London, Berlin, Kolkata, Auckland in summer.
    const clocks = [-600, -300, 0, 60, 330, 780];
    for (const there of clocks) {
      for (const here of clocks) {
        expect(sameDate(fromWallClock(christmasEve, there), here)).toBe(fromWallClock(christmasEve, here));
      }
    }
  });
});

describe('where a day can begin at one in the morning', () => {
  /** Clocks go from midnight straight to one on this day. */
  const change = (at: number, before: number) => (moment: number) => (moment < at ? before : before + 60);

  it('begins it then', () => {
    const santiago = change(Date.UTC(2026, 8, 6, 4), -240);
    const cairo = change(Date.UTC(2026, 3, 23, 22), 120);
    expect(iso(fromWallClock(Date.UTC(2026, 8, 6), santiago))).toBe('2026-09-06T04:00:00.000Z');
    expect(iso(fromWallClock(Date.UTC(2026, 3, 24), cairo))).toBe('2026-04-23T22:00:00.000Z');
    expect(iso(dayStart(Date.UTC(2026, 8, 6, 15), santiago))).toBe('2026-09-06T04:00:00.000Z');

    const plan = parseQuickAdd('picnic 6 september', { now: Date.UTC(2026, 8, 1, 12), utcOffsetMinutes: santiago });
    expect([plan.startsAt!, plan.endsAt!].map(iso)).toEqual(['2026-09-06T04:00:00.000Z', '2026-09-07T03:00:00.000Z']);
  });
});

describe('with a clock that changes twice a year', () => {
  const before = process.env.TZ;
  beforeAll(() => {
    // UTC+1, and UTC+2 from 02:00 on 28 March to 03:00 on 31 October 2027.
    process.env.TZ = 'Europe/Berlin';
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });

  /** Monday 21 December 2026, 11:00 in Berlin. */
  const WINTER = Date.UTC(2026, 11, 21, 10);
  /** Friday 26 March 2027, 11:00: the last winter weekend starts tomorrow. */
  const LAST_FRIDAY = Date.UTC(2027, 2, 26, 10);
  const here = { utcOffsetMinutes: deviceOffset };

  it('reads and sets the clock on the wall', () => {
    const spring = Date.UTC(2027, 3, 5, 7);
    expect(wallClock(spring, deviceOffset).getUTCHours()).toBe(9);
    expect(iso(fromWallClock(Date.UTC(2027, 3, 5, 9), deviceOffset))).toBe('2027-04-05T07:00:00.000Z');
    expect(iso(fromWallClock(Date.UTC(2027, 0, 5, 9), deviceOffset))).toBe('2027-01-05T08:00:00.000Z');
  });

  it('counts days, not hours', () => {
    // Two midnights on, one of them after a day of 23 hours.
    expect(iso(dayStart(LAST_FRIDAY, deviceOffset, 2))).toBe('2027-03-27T23:00:00.000Z');
    expect(iso(dayStart(LAST_FRIDAY, deviceOffset, 3))).toBe('2027-03-28T22:00:00.000Z');
  });

  it('puts nine in the morning at nine, also on the other side of the change', () => {
    const plan = parseQuickAdd('dentist 5 april 9am', { now: WINTER, ...here });
    expect(iso(plan.startsAt!)).toBe('2027-04-05T07:00:00.000Z');
    expect(plan.endsAt! - plan.startsAt!).toBe(3600_000);
  });

  it('gives a whole day its own two midnights', () => {
    const plan = parseQuickAdd('picnic 28 march', { now: WINTER, ...here });
    expect(plan.allDay).toBe(true);
    expect(iso(plan.startsAt!)).toBe('2027-03-27T23:00:00.000Z');
    expect(iso(plan.endsAt!)).toBe('2027-03-28T22:00:00.000Z');
  });

  it('finds the right day when it is late in the evening', () => {
    // Saturday 23:30. In 24 hours it is Monday already, because Sunday is short.
    const plan = parseQuickAdd('brunch tomorrow 11am', { now: Date.UTC(2027, 2, 27, 22, 30), ...here });
    expect(iso(plan.startsAt!)).toBe('2027-03-28T09:00:00.000Z');
  });

  it('lists a to-do under the day it is due', () => {
    const due = parseQuickAdd('taxes 5 april', { now: WINTER, ...here }).startsAt!;
    const [day] = groupUpcomingByDay([{ id: 't', title: 'taxes', done: false, dueAt: due }], here);
    expect(day!.dayStart).toBe(due);
    // Still tomorrow's business at the end of the day before.
    const eve = Date.UTC(2027, 3, 4, 21, 59);
    expect(bucketFor({ id: 't', title: 'taxes', done: false, dueAt: due }, { now: eve, ...here })).toBe('upcoming');
  });

  it('brings a chore back on a day, not at an odd hour', () => {
    const bins: ChoreLike = {
      id: 'c',
      title: 'Bins',
      everyDays: 7,
      nextDueAt: dayStart(LAST_FRIDAY, deviceOffset),
      mode: 'anyone',
      assigneeId: null,
      effort: 1,
      history: [],
      paused: false,
    };
    const { nextDueAt } = completeChore(bins, 'me', ['me'], { now: LAST_FRIDAY, ...here });
    expect(iso(nextDueAt)).toBe('2027-04-01T22:00:00.000Z');
    expect(daysUntilDue({ ...bins, nextDueAt }, { now: LAST_FRIDAY, ...here })).toBe(7);
  });

  it('proposes the same evening hours on both sides', () => {
    const slots = findFreeSlots([], ['me'], {
      from: LAST_FRIDAY,
      to: LAST_FRIDAY + 4 * DAY,
      durationMinutes: 60,
      dayStartMinutes: 18 * 60,
      dayEndMinutes: 22 * 60,
      maxPerDay: 1,
      ...here,
    });
    expect(slots.map((slot) => new Date(slot.startsAt).getHours())).toEqual([18, 18, 18, 18]);
  });

  it('recognises a chat it has imported before the change', async () => {
    const archive = new PhoneArchive(new Documents(new Folder()), () => String(Math.random()));
    const content = '05.01.2027, 20:15 - Ada: Are you coming?\n06.07.2027, 20:15 - Deniz: On my way';
    expect((await archive.import({ content, chatName: 'Us' })).addedCount).toBe(2);
    expect((await archive.import({ content, chatName: 'Us' })).addedCount).toBe(0);

    const { messages } = await archive.messages({ chat: 'Us', limit: 10 });
    expect(messages.map((message) => iso(message.sentAt))).toEqual([
      '2027-01-05T19:15:00.000Z',
      '2027-07-06T18:15:00.000Z',
    ]);
  });
});
