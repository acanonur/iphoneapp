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
  // Which distance applies depends on the moment being looked for. Taking a
  // guess and asking again with that is right except in the hour that the
  // clocks skip or go through twice, where there is no right.
  const guess = reading - minutesAt(offset, reading) * MINUTE;
  return reading - minutesAt(offset, guess) * MINUTE;
}

/** The midnight that begins the day `at` is in, or the day that many days on. */
export function dayStart(at: number, offset: UtcOffset, days = 0): number {
  const midnight = wallClock(at, offset).setUTCHours(0, 0, 0, 0);
  return fromWallClock(midnight + days * DAY, offset);
}
