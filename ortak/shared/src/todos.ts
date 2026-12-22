/**
 * To-dos from the words somebody typed, and what their due time says.
 *
 * A to-do is due on a day or at an hour, and has one number for both. A day
 * alone is nine in the morning: a good moment for a reminder, and still the same
 * date a few time zones away. One second on top tells it from nine o'clock that
 * somebody asked for, because nobody asks for a second.
 */

import { parseQuickAdd, type QuickAddOptions } from './datetime.js';
import { fromWallClock, wallClock, type UtcOffset } from './localTime.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NO_HOUR = 9 * 60 * MINUTE + 1000;

const timeOfDay = (at: number, offset: UtcOffset): number => wallClock(at, offset).getTime() % DAY;

/** Whether it is due at an hour. Midnight is where a whole day begins, not an appointment. */
export function hasHour(dueAt: number, offset: UtcOffset): boolean {
  const time = timeOfDay(dueAt, offset);
  return time !== 0 && time % MINUTE === 0;
}

/** Due on the day `at` is in, and at the hour it was due `before`, if that had one. */
export function dueOn(at: number, offset: UtcOffset, before: number | null = null): number {
  const midnight = wallClock(at, offset).setUTCHours(0, 0, 0, 0);
  const time = before !== null && hasHour(before, offset) ? timeOfDay(before, offset) : NO_HOUR;
  return fromWallClock(midnight + time, offset);
}

/** What a plan has a place for and a to-do has not. */
const ASIDE = new Set(['time-range', 'duration', 'location']);

/**
 * The to-do in "collect Mia friday 4pm @ Lindenstr. 12", or null if it says no
 * day. Where to, and until when, go in its notes, in the words they were typed in.
 */
export function readDatedTodo(
  text: string,
  options: QuickAddOptions = {},
): { title: string; notes: string | null; dueAt: number } | null {
  const { title, startsAt, allDay, matched } = parseQuickAdd(text, options);
  if (startsAt === null) return null;
  const aside = matched.filter(({ kind }) => ASIDE.has(kind)).map((said) => said.text.trim());
  return {
    title,
    notes: aside.join('\n') || null,
    dueAt: allDay
      ? dueOn(startsAt, options.utcOffsetMinutes ?? 0)
      : // Due at midnight is due at the end of that day, not on the next one.
        startsAt - (hasHour(startsAt, options.utcOffsetMinutes ?? 0) ? 0 : MINUTE),
  };
}
