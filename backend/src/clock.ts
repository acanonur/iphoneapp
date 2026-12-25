import { countryOf } from './countries.js';

/**
 * What time it is where the phone rings. The caller may be anywhere, and the
 * server is somewhere else again; the person who is woken up is over there.
 */

/** The zones a number may be in; none for a country nothing is known about. */
export function zonesOf(number: string): string[] {
  return countryOf(number)?.zones ?? [];
}

function minutesIntoTheDay(zone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return of('hour') * 60 + of('minute');
}

/** The hours in which phones may ring, from the full hour to the full hour. */
export interface CallingHours {
  from: number;
  until: number;
}

/**
 * Whether it is a decent hour to ring this number. In a wide country it has
 * to be one everywhere. Where the clock is not known, nobody is held up.
 */
export function withinHours(number: string, hours: CallingHours, now: Date): boolean {
  return zonesOf(number).every((zone) => {
    const minutes = minutesIntoTheDay(zone, now);
    return minutes >= hours.from * 60 && minutes < hours.until * 60;
  });
}

const QUARTER_MS = 15 * 60_000;

/** When this number may be rung again, for a time at which it may not. */
export function nextWithinHours(number: string, hours: CallingHours, now: Date): Date {
  // All clocks of this world are full quarters of an hour apart.
  let at = Math.ceil(now.getTime() / QUARTER_MS) * QUARTER_MS;
  const end = at + 48 * 3_600_000;
  while (at < end && !withinHours(number, hours, new Date(at))) at += QUARTER_MS;
  return new Date(at);
}

/** Date and time where the phone rings, in words: "Friday, 25 December 2026, 14:05". */
export function clockAt(number: string | null, now: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zonesOf(number ?? '')[0] ?? 'Europe/Berlin',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .replace(' at ', ', ');
}
