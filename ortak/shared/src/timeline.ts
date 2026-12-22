/**
 * The visual day, in the shape Structured popularised.
 *
 * The insight worth taking is that the *gaps* matter as much as the events. A
 * plain agenda list tells you what you have on; a timeline tells you that you
 * have two and a half hours free after lunch, which is the thing you actually
 * decide with.
 *
 * So this builds an ordered strip of blocks covering the whole waking day —
 * commitments, other people's commitments, and the free space between them —
 * ready to be drawn as proportional bars.
 */

import type { BusyInterval, Interval } from './availability.js';
import { freeIntervals, mergeIntervals } from './availability.js';
import { sameName } from './people.js';

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;

export type BlockKind = 'event' | 'busy' | 'gap';

export interface TimelineBlock {
  /** Plans in other projects are `busy` too, drawn as quietly as those from a device calendar. */
  kind: BlockKind;
  startsAt: number;
  endsAt: number;
  /** The hours of the whole plan, of which the block may be only this day's part. */
  whole?: Interval;
  /** Minutes the block covers, for proportional heights. */
  minutes: number;
  title: string | null;
  location: string | null;
  /** Shared-event id, when this block is one. */
  eventId?: string;
  /** Whose commitment this is, or which other project the plan is in. */
  ownerId?: string;
  color?: string | null;
  /** True when the block overlaps something else — the double-booking warning. */
  overlapping?: boolean;
}

export interface TimelineEvent extends Interval {
  id: string;
  title: string;
  location?: string | null;
  allDay?: boolean;
  color?: string | null;
  /** The project it is in, if that is not the one on screen. */
  elsewhere?: string;
}

export interface TimelineOptions {
  /** Local midnight of the day being drawn. */
  dayStart: number;
  /** The next local midnight, which is 23 or 25 hours later when the clocks change. */
  dayEnd?: number;
  /** The waking day, as minutes from midnight. Only here is free time drawn. */
  windowStartMinutes?: number;
  windowEndMinutes?: number;
  /** Gaps shorter than this are absorbed rather than drawn as free time. */
  minGapMinutes?: number;
  /** Nobody can plan anything into time that has passed, so free time starts here. */
  now?: number;
}

export interface DayTimeline {
  blocks: TimelineBlock[];
  /** All-day events, which sit above the timeline rather than inside it. */
  allDay: TimelineEvent[];
  /** What the blocks add up to. */
  freeMinutes: number;
  busyMinutes: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function isSamePlan(a: TimelineEvent, b: TimelineEvent): boolean {
  return a.startsAt === b.startsAt && a.endsAt === b.endsAt && sameName(a.title, b.title);
}

function minutesIn(spans: readonly Interval[]): number {
  return Math.round(spans.reduce((sum, span) => sum + (span.endsAt - span.startsAt), 0) / MINUTE);
}

/**
 * Build one day's timeline.
 *
 * `events` are this person's plans, in this project and in others, drawn
 * whatever the hour: a flight at six in the morning is the last thing to leave
 * out. `busy` is what each person's own device calendar says. Both are drawn, so
 * you can see that Tuesday evening is free for you but not for Deniz before
 * suggesting it.
 */
export function buildDayTimeline(
  events: readonly TimelineEvent[],
  busy: readonly BusyInterval[],
  options: TimelineOptions,
): DayTimeline {
  const {
    dayStart,
    dayEnd = dayStart + 24 * 60 * MINUTE,
    windowStartMinutes = 7 * 60,
    windowEndMinutes = 23 * 60,
    minGapMinutes = 20,
    now = dayStart,
  } = options;

  const windowStart = dayStart + windowStartMinutes * MINUTE;
  const windowEnd = dayStart + windowEndMinutes * MINUTE;

  const onThisDay = events.filter((e) => e.endsAt > dayStart && e.startsAt < dayEnd);
  const allDay = onThisDay.filter((e) => e.allDay);
  const timed = onThisDay
    .filter((e) => !e.allDay)
    .sort(
      (a, b) => a.startsAt - b.startsAt || a.endsAt - b.endsAt || Number(!!a.elsewhere) - Number(!!b.elsewhere),
    )
    // The same plan in two projects is still one plan, and no double booking.
    .filter((e, index, all) => !e.elsewhere || !all.slice(0, index).some((other) => isSamePlan(e, other)));

  const dayBusy = busy.filter((b) => b.endsAt > dayStart && b.startsAt < dayEnd);

  const blocks: TimelineBlock[] = [];

  for (const event of timed) {
    const startsAt = clamp(event.startsAt, dayStart, dayEnd);
    const endsAt = clamp(event.endsAt, dayStart, dayEnd);

    // Flag anything that collides with another plan.
    const overlapping = timed.some(
      (other) => other !== event && other.startsAt < event.endsAt && other.endsAt > event.startsAt,
    );

    blocks.push({
      startsAt,
      endsAt,
      whole: { startsAt: event.startsAt, endsAt: event.endsAt },
      minutes: minutesIn([{ startsAt, endsAt }]),
      title: event.title,
      location: event.location ?? null,
      color: event.color ?? null,
      overlapping,
      ...(event.elsewhere
        ? { kind: 'busy' as const, ownerId: event.elsewhere }
        : { kind: 'event' as const, eventId: event.id }),
    });
  }

  // A personal commitment is only worth drawing where it isn't already covered
  // by a plan in this project — otherwise every dinner appears twice.
  const sharedSpans = mergeIntervals(timed.filter((e) => !e.elsewhere));
  for (const block of dayBusy) {
    const clippedStart = clamp(block.startsAt, windowStart, windowEnd);
    const clippedEnd = clamp(block.endsAt, windowStart, windowEnd);
    if (clippedEnd <= clippedStart) continue;

    for (const remaining of freeIntervals(sharedSpans, clippedStart, clippedEnd)) {
      blocks.push({
        kind: 'busy',
        startsAt: remaining.startsAt,
        endsAt: remaining.endsAt,
        minutes: minutesIn([remaining]),
        title: block.label ?? null,
        location: null,
        ownerId: block.ownerId,
      });
    }
  }

  const busyMinutes = minutesIn(mergeIntervals(blocks));

  // Whatever is left over is free time, and drawing it is the whole point.
  const occupied = mergeIntervals([...timed, ...dayBusy]);
  const freeFrom = Math.max(windowStart, Math.ceil(now / QUARTER) * QUARTER);
  const gaps: TimelineBlock[] = (freeFrom < windowEnd ? freeIntervals(occupied, freeFrom, windowEnd) : [])
    .map((gap) => ({ kind: 'gap' as const, ...gap, minutes: minutesIn([gap]), title: null, location: null }))
    .filter((gap) => gap.minutes >= minGapMinutes);

  blocks.push(...gaps);
  blocks.sort((a, b) => a.startsAt - b.startsAt || a.endsAt - b.endsAt);

  return { blocks, allDay, busyMinutes, freeMinutes: minutesIn(gaps) };
}

/** "2h 30m" / "45m" — for gap labels. */
export function formatDuration(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
