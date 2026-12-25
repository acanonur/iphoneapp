import { describe, expect, it } from 'vitest';
import { zonesOf } from '../src/clock.js';
import { DEFAULT_BLOCKED_PREFIXES, refusalFor } from '../src/destinations.js';

const EVERYWHERE = ['+49', '+90', '+44', '+43', '+39', '+1'];
const refusal = (number: string, allowed = EVERYWHERE) => refusalFor(number, allowed, DEFAULT_BLOCKED_PREFIXES);

describe('which numbers are dialled', () => {
  it.each([
    '+493012345678', // Berlin
    '+4915112345678', // a German mobile
    '+4916212345678',
    '+498001234567', // free of charge
    '+902121234567', // Istanbul
    '+904441234', // Turkish companies
    '+442071234567',
    '+390612345678', // Italy keeps its 0
    '+12125550123',
  ])('%s is', (number) => {
    expect(refusal(number)).toBeNull();
  });

  it.each([
    ['premium rate', '+49900123456'],
    ['televoting', '+491371234567', '+491381234567'],
    ['service numbers', '+491801234567', '+491891234'],
    ['directory enquiries', '+4911833'],
    ['personal numbers, ten times as dear', '+4970012345678', '+4970112345678'],
    ['the prefixes of other phone companies', '+4901077', '+49107712345'],
    ['police and emergency', '+49110', '+49112', '+901121234', '+19111234567'],
  ])('%s are not', (_what, ...numbers) => {
    for (const number of numbers) expect(refusal(number)).toBe('special');
  });

  // It would be the same number a second time, unknown to every list.
  it.each([
    '+4903012345678',
    '+490900123456',
    '+490112',
    '+9002121234567',
    '+4402071234567',
    '+430123456789',
    '+101234567890',
    '+112125550123',
  ])('nor is %s, with the 0 or 1 that is only dialled inside the country', (number) => {
    expect(refusal(number)).toBe('special');
  });

  it('are opened again by naming the range, and by nothing less', () => {
    expect(refusal('+4970012345678', ['+49', '+49700'])).toBeNull();
    expect(refusal('+4970112345678', ['+49', '+49700'])).toBe('special');
    expect(refusal('+3312345678', ['+49'])).toBe('country');
  });
});

describe('what time it is there', () => {
  it('is known for the ends of America, too', () => {
    expect(zonesOf('+18085550123')).toEqual(['Pacific/Honolulu']);
    expect(zonesOf('+17095550123')).toEqual(['America/St_Johns']);
    expect(zonesOf('+12125550123')).toHaveLength(2);
    expect(zonesOf('+380441234567')).toEqual(['Europe/Kyiv']);
    expect(zonesOf('+999123456')).toEqual([]);
  });

  it('can be told for every country in the table', () => {
    for (const prefix of ['+355', '+373', '+380', '+382', '+389', '+1506', '+1782', '+1902', '+1907', '+49', '+90']) {
      for (const zone of zonesOf(`${prefix}1234567`)) {
        expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).not.toThrow();
      }
    }
  });
});
