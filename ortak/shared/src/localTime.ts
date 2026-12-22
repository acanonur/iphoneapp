/**
 * Days and hours as the clock on the wall has them.
 *
 * How far that clock is from UTC is not one number: where there is daylight
 * saving time it changes twice a year, and "9am" on a day in April worked out
 * with December's distance ends up in the calendar at ten.
 */

/**
 * Minutes east of UTC. Either a plain number, which is all a request to a
 * server can carry, or whatever a clock says at a given moment.
 */
export type UtcOffset = number | ((at: number) => number);

/** The clock of the device this runs on. */
export const deviceOffset = (at: number): number => -new Date(at).getTimezoneOffset();

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const minutesAt = (offset: UtcOffset, at: number): number =>
  typeof offset === 'number' ? offset : offset(at);

/** The wall clock at `at`, as a Date whose UTC fields read what the clock does. */
export function wallClock(at: number, offset: UtcOffset): Date {
  return new Date(at + minutesAt(offset, at) * MINUTE);
}

/** The moment a wall clock reads this, given the way `wallClock` returns it. */
export function fromWallClock(reading: number, offset: UtcOffset): number {
  // Which distance applies depends on the moment being looked for, so take a
  // guess and ask again with that.
  const guess = reading - minutesAt(offset, reading) * MINUTE;
  const moment = reading - minutesAt(offset, guess) * MINUTE;
  // A time that the clocks skip is never read off any. What comes right after
  // the gap will do: where midnight is skipped, the day begins at one.
  return minutesAt(offset, moment) === minutesAt(offset, guess) ? moment : Math.max(guess, moment);
}

/** The midnight that begins the day `at` is in, or the day that many days on. */
export function dayStart(at: number, offset: UtcOffset, days = 0): number {
  const midnight = wallClock(at, offset).setUTCHours(0, 0, 0, 0);
  return fromWallClock(midnight + days * DAY, offset);
}

/** But for a few small islands, clocks are from ten hours behind UTC to this much ahead of it. */
const FURTHEST_AHEAD = 13.75 * 60 * MINUTE;

/**
 * When the same date begins on this clock, given the midnight it began with on
 * somebody else's.
 *
 * A whole day is stored as the moment it began for whoever wrote it down. For
 * somebody further west that is still the evening before, which would put a
 * birthday on the wrong day. But those clocks are all less than a day apart, so
 * there is only one date that can have begun at that moment.
 */
export function sameDate(midnight: number, offset: UtcOffset): number {
  return fromWallClock(Math.floor((midnight + FURTHEST_AHEAD) / DAY) * DAY, offset);
}
