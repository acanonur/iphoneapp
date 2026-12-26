import { isElsewhereBehindOne } from './countries.js';

/**
 * Which numbers the server is willing to dial.
 *
 * The country allowlist alone is not enough to protect the owner's money:
 * inside every allowed country there are numbers that cost many times a
 * normal call (premium-rate, televoting, directory enquiries), and behind
 * "+1" sit some twenty-five countries and territories that share the prefix
 * with the US and Canada but are charged as international calls — the usual
 * destination of "call me back" scams. A secretary has no business calling
 * any of them, and nobody asks one to call the police.
 */

/** Refused although the country is allowed. Longest-known special ranges only. */
export const DEFAULT_BLOCKED_PREFIXES = [
  // Germany: premium rate, televoting, directory enquiries, service numbers
  // with a price of their own, online services, personal numbers (a minute
  // costs ten times as much), the prefixes of other phone companies; police
  // and emergency.
  '+49900',
  '+4913',
  '+49118',
  '+4918',
  '+4919',
  '+4910',
  '+4912',
  '+49700',
  '+49701',
  '+49110',
  '+49112',
  // Türkiye: premium rate; nothing a person can be reached on starts with 1
  // (emergency and service short codes).
  '+90900',
  '+901',
  // United Kingdom: premium rate (and 999), personal numbering, the dearer
  // service numbers.
  '+449',
  '+4470',
  '+44871',
  '+44872',
  '+44873',
  // US and Canada: premium rate, and 911.
  '+1900',
  '+1976',
  '+1911',
  // With the 0 (in America: the 1) that is only dialled inside the country,
  // it is no number at all — or the same one a second time, past everything
  // that is known about it: that somebody there does not want to be called,
  // or that it is one of the numbers above. The app leaves it out by itself.
  ...['+49', '+90', '+44', '+43', '+41', '+31', '+33', '+32', '+1'].map((code) => `${code}0`),
  '+11',
];

/**
 * Berlin numbers that belong to nobody and never will: the Bundesnetzagentur
 * keeps them free for films ("drama numbers"). A call to one of them is acted
 * out by the server, never dialled - so the app can be tried, and be shown to
 * Apple, without ringing anybody.
 */
export const PRACTICE_PREFIX = '+493023125';
/** The one of them the app offers. */
export const PRACTICE_NUMBER = `${PRACTICE_PREFIX}042`;

export function isPracticeNumber(number: string | null): boolean {
  return number !== null && number.startsWith(PRACTICE_PREFIX) && number.length === PRACTICE_NUMBER.length;
}

export type Refusal = 'country' | 'special';

/**
 * Whether a number (E.164, "+4930…") may be dialled.
 * `country`: its country is not on the owner's list. `special`: it is a
 * premium-rate, service or emergency number, one of the costly "+1" places,
 * or in a range the owner refuses themselves (`alwaysBlocked`).
 *
 * One rule opens a built-in refusal again: an entry on the owner's own list
 * that names the range — "+1876" for Jamaica, "+49900" for German premium
 * rate. Nothing is opened by accident: "+49" does not open "+49900". What
 * the owner chose to refuse is never opened by anything.
 */
export function refusalFor(
  number: string,
  allowedPrefixes: string[],
  blockedPrefixes: string[],
  alwaysBlocked: string[] = [],
): Refusal | null {
  if (!allowedPrefixes.some((prefix) => number.startsWith(prefix))) return 'country';
  if (alwaysBlocked.some((prefix) => number.startsWith(prefix))) return 'special';
  // The longest built-in range the number falls into decides.
  const builtIn = blockedPrefixes
    .filter((prefix) => number.startsWith(prefix))
    .sort((left, right) => right.length - left.length)[0];
  const blocked = builtIn ?? (isElsewhereBehindOne(number) ? number.slice(0, 5) : null);
  if (!blocked) return null;
  const deliberate = allowedPrefixes.some(
    (prefix) => prefix.length >= blocked.length && number.startsWith(prefix),
  );
  return deliberate ? null : 'special';
}

/**
 * Behind these country codes, the 0 a number begins with at home is not
 * dialled. (Not everywhere: Italy keeps it.) The app has the same list.
 */
const ZERO_AT_HOME = /^(49|90|44|43|41|31|33|32)0(?=\d)/;

/**
 * "+49180" from what an owner may type: "49180", "0049180", " +49 180 ",
 * "+49 (0) 180", "+49 0180". Null for something that is no prefix at all.
 */
export function asPrefix(entry: string): string | null {
  const digits = entry
    // The "(0)" written after a country code is not dialled.
    .replace(/\(0\)/g, '')
    .replace(/[^\d+]/g, '')
    // "00" is how "+" is dialled; "+00" is both at once.
    .replace(/^\+?00/, '+')
    .replace(/^\++/, '')
    .replace(ZERO_AT_HOME, '$1');
  return /^\d+$/.test(digits) ? `+${digits}` : null;
}
