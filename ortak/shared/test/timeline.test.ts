import { describe, expect, it } from 'vitest';
import { buildDayTimeline, formatDuration, type TimelineEvent } from '../src/timeline.js';
import type { BusyInterval } from '../src/availability.js';

const H = 3600_000;
const DAY_START = Date.UTC(2025, 7, 18); // Monday, local midnight at UTC+0

const at = (hour: number, minute = 0) => DAY_START + hour * H + minute * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

function event(id: string, fromHour: number, toHour: number, over: Partial<TimelineEvent> = {}): TimelineEvent {
  return { id, title: id, startsAt: at(fromHour), endsAt: at(toHour), ...over };
}

const base = { dayStart: DAY_START, windowStartMinutes: 8 * 60, windowEndMinutes: 22 * 60 };

describe('buildDayTimeline', () => {
  it('shows an empty day as one large gap', () => {
    const timeline = buildDayTimeline([], [], base);
    expect(timeline.blocks).toHaveLength(1);
    expect(timeline.blocks[0]!.kind).toBe('gap');
    expect(timeline.freeMinutes).toBe(14 * 60);
    expect(timeline.busyMinutes).toBe(0);
  });

  it('interleaves events with the gaps between them', () => {
    const timeline = buildDayTimeline([event('lunch', 12, 13), event('dentist', 16, 17)], [], base);
    expect(timeline.blocks.map((b) => b.kind)).toEqual(['gap', 'event', 'gap', 'event', 'gap']);
    expect(timeline.blocks[1]!.title).toBe('lunch');
    expect(timeline.busyMinutes).toBe(120);
    expect(timeline.freeMinutes).toBe(14 * 60 - 120);
  });

  it('reports gap sizes, which is the point of the view', () => {
    const timeline = buildDayTimeline([event('lunch', 12, 13)], [], base);
    const gaps = timeline.blocks.filter((b) => b.kind === 'gap');
    expect(gaps[0]!.minutes).toBe(4 * 60); // 08:00-12:00
    expect(gaps[1]!.minutes).toBe(9 * 60); // 13:00-22:00
  });

  it('absorbs gaps too short to be useful', () => {
    const timeline = buildDayTimeline([event('a', 12, 13), event('b', 13, 14)], [], {
      ...base,
      minGapMinutes: 20,
    });
    // Back-to-back events leave no gap block between them.
    const kinds = timeline.blocks.map((b) => b.kind);
    expect(kinds).toEqual(['gap', 'event', 'event', 'gap']);
  });

  it('shows a plan at any hour, but free time only while people are up', () => {
    const timeline = buildDayTimeline([event('flight', 5, 7), event('late film', 22, 24)], [], base);
    expect(timeline.blocks.map((b) => [b.title ?? b.kind, iso(b.startsAt), b.minutes])).toEqual([
      ['flight', iso(at(5)), 120],
      ['gap', iso(at(8)), 14 * 60],
      ['late film', iso(at(22)), 120],
    ]);
    expect(timeline.busyMinutes).toBe(240);
  });

  it('shows the part of a plan that falls on this day', () => {
    const party = event('party', -2, 3);
    expect(buildDayTimeline([party], [], base).blocks[0]).toMatchObject({
      startsAt: at(0),
      endsAt: at(3),
      whole: { startsAt: at(-2), endsAt: at(3) },
      minutes: 180,
    });
    expect(buildDayTimeline([event('party', 23, 27)], [], base).blocks.at(-1)).toMatchObject({
      startsAt: at(23),
      endsAt: at(24),
    });
  });

  it('goes by the real end of the day when the clocks change', () => {
    // 25 hours long: half past eleven at night is 24.5 hours after midnight.
    const late = { id: 'late', title: 'late', startsAt: at(24, 30), endsAt: at(25) };
    expect(buildDayTimeline([late], [], { ...base, dayEnd: at(25) }).blocks.at(-1)!.title).toBe('late');
    expect(buildDayTimeline([late], [], base).blocks.map((b) => b.kind)).toEqual(['gap']);
  });

  it('separates all-day events from the timeline', () => {
    const timeline = buildDayTimeline([event('birthday', 0, 24, { allDay: true }), event('lunch', 12, 13)], [], base);
    expect(timeline.allDay.map((e) => e.id)).toEqual(['birthday']);
    expect(timeline.blocks.filter((b) => b.kind === 'event').map((b) => b.title)).toEqual(['lunch']);
  });

  it('shows an all-day event only on its own days', () => {
    const events = [
      event('yesterday', -24, 0, { allDay: true }),
      event('trip', -24, 48, { allDay: true }),
      event('tomorrow', 24, 48, { allDay: true }),
    ];
    expect(buildDayTimeline(events, [], base).allDay.map((e) => e.id)).toEqual(['trip']);
  });

  it('flags double-booked events', () => {
    const timeline = buildDayTimeline([event('a', 12, 14), event('b', 13, 15)], [], base);
    const events = timeline.blocks.filter((b) => b.kind === 'event');
    expect(events.every((b) => b.overlapping)).toBe(true);
  });

  it('draws the other person’s commitments alongside shared plans', () => {
    const busy: BusyInterval[] = [{ ownerId: 'deniz', startsAt: at(9), endsAt: at(11), label: null }];
    const timeline = buildDayTimeline([event('lunch', 12, 13)], busy, base);

    const busyBlocks = timeline.blocks.filter((b) => b.kind === 'busy');
    expect(busyBlocks).toHaveLength(1);
    expect(busyBlocks[0]!.ownerId).toBe('deniz');
    expect(busyBlocks[0]!.minutes).toBe(120);
    // Free time now accounts for both the shared plan and her work.
    expect(timeline.busyMinutes).toBe(180);
  });

  it('does not draw a personal commitment twice when it mirrors a shared plan', () => {
    // The shared dinner has already been mirrored into her device calendar, so
    // it comes back as busy time covering exactly the same span.
    const busy: BusyInterval[] = [{ ownerId: 'deniz', startsAt: at(19), endsAt: at(21) }];
    const timeline = buildDayTimeline([event('dinner', 19, 21)], busy, base);

    expect(timeline.blocks.filter((b) => b.kind === 'busy')).toHaveLength(0);
    expect(timeline.blocks.filter((b) => b.kind === 'event')).toHaveLength(1);
    expect(timeline.busyMinutes).toBe(120);
  });

  it('draws only the part of a commitment not covered by a shared plan', () => {
    const busy: BusyInterval[] = [{ ownerId: 'deniz', startsAt: at(18), endsAt: at(21) }];
    const timeline = buildDayTimeline([event('dinner', 19, 21)], busy, base);

    const busyBlocks = timeline.blocks.filter((b) => b.kind === 'busy');
    expect(busyBlocks).toHaveLength(1);
    expect(busyBlocks[0]!.minutes).toBe(60); // just 18:00-19:00
  });

  describe('with a plan in another project', () => {
    const football = (fromHour: number, toHour: number, over: Partial<TimelineEvent> = {}) =>
      event('football', fromHour, toHour, { elsewhere: 'club', ...over });

    it('draws it whatever the hour, under the name of that project', () => {
      const timeline = buildDayTimeline([football(5, 7), event('lunch', 12, 13)], [], base);
      expect(timeline.blocks[0]).toMatchObject({ kind: 'busy', title: 'football', ownerId: 'club', minutes: 120 });
      expect(timeline.blocks[0]!.eventId).toBeUndefined();
      expect(timeline.busyMinutes).toBe(180);
    });

    it('warns of a double booking, instead of leaving it out', () => {
      const timeline = buildDayTimeline([event('dinner', 19, 21), football(18, 20), event('lunch', 12, 13)], [], base);
      const drawn = timeline.blocks.filter((b) => b.kind !== 'gap');
      expect(drawn.map((b) => [b.title, b.overlapping])).toEqual([
        ['lunch', false],
        ['football', true],
        ['dinner', true],
      ]);
      expect(timeline.busyMinutes).toBe(240);
    });

    it('takes the same plan in both for one', () => {
      const events = [football(18, 20, { title: ' Football' }), event('here', 18, 20, { title: 'football' })];
      const drawn = buildDayTimeline(events, [], base).blocks.filter((b) => b.kind !== 'gap');
      expect(drawn).toHaveLength(1);
      expect(drawn[0]).toMatchObject({ kind: 'event', eventId: 'here', overlapping: false });
      // Two of the same in one project are both there: one of them may have to go.
      expect(buildDayTimeline([event('a', 9, 10), event('a', 9, 10)], [], base).blocks[1]!.overlapping).toBe(true);
    });

    it('still shows that somebody else is busy at that time', () => {
      const busy: BusyInterval[] = [{ ownerId: 'deniz', startsAt: at(18), endsAt: at(20) }];
      const drawn = buildDayTimeline([football(18, 20)], busy, base).blocks.filter((b) => b.kind === 'busy');
      expect(drawn.map((b) => b.ownerId)).toEqual(['club', 'deniz']);
    });
  });

  it('does not offer time that has passed', () => {
    // 08:00-14:00 and 15:00-22:00 are free, but it is ten past five in the afternoon.
    const timeline = buildDayTimeline([event('lunch', 14, 15)], [], { ...base, now: at(17, 10) });
    expect(timeline.blocks.map((b) => b.kind)).toEqual(['event', 'gap']);
    expect(timeline.blocks[1]).toMatchObject({ startsAt: at(17, 15), minutes: 4 * 60 + 45 });
    expect(timeline.freeMinutes).toBe(4 * 60 + 45);
  });

  it('has no free time left once the day is over', () => {
    const timeline = buildDayTimeline([event('lunch', 14, 15)], [], { ...base, now: at(21, 50) });
    expect(timeline.blocks.map((b) => b.kind)).toEqual(['event']);
    expect(buildDayTimeline([], [], { ...base, now: at(23) }).blocks).toEqual([]);
  });

  it('returns blocks in chronological order', () => {
    const timeline = buildDayTimeline([event('late', 20, 21), event('early', 9, 10)], [], base);
    const starts = timeline.blocks.map((b) => b.startsAt);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it('shows a fully booked day with no gaps', () => {
    const timeline = buildDayTimeline([event('all', 8, 22)], [], base);
    expect(timeline.blocks.filter((b) => b.kind === 'gap')).toHaveLength(0);
    expect(timeline.freeMinutes).toBe(0);
  });
});

describe('formatDuration', () => {
  it('reads the way a person would say it', () => {
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(150)).toBe('2h 30m');
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(-5)).toBe('0m');
  });
});
