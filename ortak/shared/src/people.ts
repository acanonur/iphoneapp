/** People's names: telling whether two are the same one, and making them short. */

import { foldSearchText } from './search.js';

/** A name the way it is compared: " Zoë" and "ZOE" are one. */
export function foldName(name: string): string {
  return foldSearchText(name).trim().replace(/\s+/g, ' ');
}

/** Whether two people go by the same name. Without a name, nobody does. */
export function sameName(a: string, b: string): boolean {
  return foldName(a) !== '' && foldName(a) === foldName(b);
}

/**
 * One character, as people see it. An accent, a skin tone or half a flag is
 * nothing by itself, and a family is several people holding on to each other.
 */
const CHARACTER =
  /(?:[\u{1F1E6}-\u{1F1FF}]{2}|\P{M}[\p{M}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]*)(?:\u200D\P{M}[\p{M}\u{1F3FB}-\u{1F3FF}]*)*/gu;

/** Up to two characters that stand for somebody, or none if there is no name. */
export function initials(name: string): string {
  const [first = '', second] = name.trim().split(/\s+/);
  const letters = first.match(CHARACTER) ?? [];
  const chosen = second ? [letters[0], second.match(CHARACTER)?.[0]] : letters.slice(0, 2);
  return chosen.join('').toUpperCase();
}
