import { describe, expect, it } from 'vitest';
import { clockAt, nextWithinHours, withinHours, zonesOf } from '../src/clock.js';
import { countryCodes, countryOf } from '../src/countries.js';

const HOURS = { from: 8, until: 21 };
const at = (time: string) => new Date(time);

describe('what time it is where the phone rings', () => {
  it('goes by the number that is called', () => {
    // Winter in Berlin (+1), in Istanbul (+3) and in London (0).
    expect(withinHours('+493012345678', HOURS, at('2026-12-25T06:59:59Z'))).toBe(false);
    expect(withinHours('+493012345678', HOURS, at('2026-12-25T07:00:00Z'))).toBe(true);
    expect(withinHours('+902121234567', HOURS, at('2026-12-25T05:00:00Z'))).toBe(true);
    expect(withinHours('+902121234567', HOURS, at('2026-12-25T18:00:00Z'))).toBe(false);
    expect(withinHours('+442071234567', HOURS, at('2026-12-25T20:59:00Z'))).toBe(true);
    // Summer in Berlin (+2).
    expect(withinHours('+493012345678', HOURS, at('2026-07-01T06:00:00Z'))).toBe(true);
    expect(withinHours('+493012345678', HOURS, at('2026-07-01T19:00:00Z'))).toBe(false);
  });

  it('asks for a decent hour everywhere in a wide country', () => {
    // Nine in New York, six in Los Angeles; then noon and nine.
    expect(withinHours('+12125550123', HOURS, at('2026-12-25T14:00:00Z'))).toBe(false);
    expect(withinHours('+12125550123', HOURS, at('2026-12-25T17:00:00Z'))).toBe(true);
  });

  it('holds nobody up where the clock is not known', () => {
    expect(zonesOf('+81312345678')).toEqual([]);
    expect(withinHours('+81312345678', HOURS, at('2026-12-25T03:00:00Z'))).toBe(true);
  });

  it('knows when it can be tried again', () => {
    const next = (number: string, now: string) => nextWithinHours(number, HOURS, at(now)).toISOString();
    expect(next('+493012345678', '2026-12-25T20:07:00Z')).toBe('2026-12-26T07:00:00.000Z');
    expect(next('+493012345678', '2026-12-25T03:00:00Z')).toBe('2026-12-25T07:00:00.000Z');
    expect(next('+902121234567', '2026-12-25T19:00:00Z')).toBe('2026-12-26T05:00:00.000Z');
    // Eight in the morning in Los Angeles.
    expect(next('+12125550123', '2026-12-25T08:00:00Z')).toBe('2026-12-25T16:00:00.000Z');
    // The night the clocks go forward (28 March 2027): one hour earlier.
    expect(next('+493012345678', '2027-03-27T22:00:00Z')).toBe('2027-03-28T06:00:00.000Z');
  });

  it('puts the date into words for Claude', () => {
    // With or without the comma, as the version of Node has it.
    expect(clockAt('+493012345678', at('2026-12-25T13:05:00Z'))).toMatch(/^Friday,? 25 December 2026, 14:05$/);
    expect(clockAt('+902121234567', at('2026-12-31T22:30:00Z'))).toMatch(/^Friday,? 1 January 2027, 01:30$/);
    expect(clockAt(null, at('2026-12-25T13:05:00Z'))).toContain('14:05');
  });
});

describe('which country a number belongs to', () => {
  it('goes by the longest prefix it knows', () => {
    expect(countryOf('+35312345678')?.codes).toEqual(['IE']);
    expect(countryOf('+4930')?.codes).toEqual(['DE']);
    expect(countryOf('+12125550123')?.codes).toEqual(['US', 'CA']);
    // Jamaica shares "+1", but neither the price nor the clock.
    expect(countryOf('+18765550123')).toBeUndefined();
    expect(countryOf('+81312345678')).toBeUndefined();
  });

  it('turns a list of prefixes into the codes of the phone companies', () => {
    expect(countryCodes(['+49', '+90', '+44', '+1', '+4930'])).toEqual({
      codes: ['DE', 'TR', 'GB', 'US', 'CA'],
      unknown: [],
    });
    expect(countryCodes(['+49', '+81'])).toEqual({ codes: ['DE'], unknown: ['+81'] });
  });
});
