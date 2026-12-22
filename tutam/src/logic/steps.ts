/**
 * The steps of a recipe between the editor, where they are lines of text, and
 * the model, where a step that is mostly waiting carries a timer.
 */

import type { Lang, Step } from '../model/types';
import { fold } from './search';
import { localise } from './text';

/** Numbers as recipes write them in words, folded: "kırk" is "kirk", "fünf" is "funf". */
const WORDS: Readonly<Record<string, number>> = {
  bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9,
  on: 10, yirmi: 20, otuz: 30, kirk: 40, elli: 50, altmis: 60, yarim: 0.5, ceyrek: 0.25,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, half: 0.5, quarter: 0.25,
  ein: 1, eine: 1, einer: 1, einem: 1, einen: 1, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
  zehn: 10, zwolf: 12, funfzehn: 15, zwanzig: 20, funfundzwanzig: 25, dreissig: 30, vierzig: 40, funfundvierzig: 45,
  funfzig: 50, sechzig: 60, halbe: 0.5, halben: 0.5, halber: 0.5, viertel: 0.25, dreiviertel: 0.75,
  anderthalb: 1.5, eineinhalb: 1.5, zweieinhalb: 2.5, dreieinhalb: 3.5,
};
const FRACTIONS: Readonly<Record<string, number>> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

const WORD = new RegExp(`\\b(?:${Object.keys(WORDS).join('|')})\\b`, 'g');
const TENS = /\b(on|yirmi|otuz|kirk|elli|twenty|thirty|forty|fifty)[\s-]*(bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|one|two|three|four|five|six|seven|eight|nine)\b/g;

/** "eine halbe Stunde", "1 buçuk saat", "half an hour", "1 1/2 hours": all with a plain number in front. */
function withDigits(text: string): string {
  return (
    fold(text)
      .replace(/\b(?:eine[rn]?\s+)?(drei)?viertelstunden?\b/g, (_, three?: string) => (three ? '45 min' : '15 min'))
      .replace(/\b(?:a\s+)?(half|quarter)\s+(?:of\s+)?(?:an?\s+)?(?=hour|minute)/g, (_, part: string) => `${WORDS[part]} `)
      // "1h30min", "1 h 5m", "1h30"
      .replace(/\b(\d+)\s*h\s*(\d\d?)\s*(?:min[a-z]*|m)\b/g, '$1 h $2 min')
      .replace(/\b(\d+)h(\d\d)\b/g, '$1 h $2 min')
      .replace(/\b(\d+)\s*h\s*(\d\d)\b/g, '$1 h $2')
      // "1 hour hr 30 minutes mins", "1 Stunde Std. 30 Minuten Min.": some recipe cards say it once more for screen readers.
      .replace(/\b(hours?|stunden?|saat)\s+(?:hours?|hrs?|h|stdn?|stunden?|saat|sa)\b\.?/g, '$1')
      .replace(/\beine[rn]?\s+(?=(?:halbe[nr]?|viertel|dreiviertel)\b)/g, '')
      .replace(TENS, (_, tens: string, ones: string) => String(WORDS[tens]! + WORDS[ones]!))
      .replace(WORD, (word) => String(WORDS[word]))
      // American magazines put a hyphen in between: "1-1/2 hours".
      .replace(/(\d+)?\s*-?\s*([½¼¾⅓⅔])/g, (_, whole: string | undefined, part: string) => ` ${Number(whole ?? 0) + FRACTIONS[part]!}`)
      .replace(/\b(?:(\d+)(?:\s+|-))?([1-9])\/([2-9])\b/g, (_, whole: string | undefined, top: string, bottom: string) =>
        String(Number(whole ?? 0) + Number(top) / Number(bottom)),
      )
      // "1 buçuk", "1 and a half", "2 und eine halbe": by now "1 bucuk", "1 and 1 0.5".
      .replace(/\b(\d+)\s*(?:bucuk|(?:and|und)\s+(?:1\s+)?0\.5)\b/g, (_, whole: string) => String(Number(whole) + 0.5))
  );
}

const NUMBER = '\\d+(?:[.,]\\d+)?';
const HOUR = 'hours?|hrs?|h|stunden?|stdn?|saat\\w*|sa';
const MINUTE = 'minut\\w*|mins?|dakk?i?ka\\w*|dk|dak';
/** The 30 of "1 saat 30 dakika" and "1 hour 30", but not of "1 hour, 350°F" or "1 hour. 30 minutes before …"; "on a rack" is "10 1 rack" by now. */
const AND_MINUTES = `(?<!(?:hours?|stunden?|saat)\\.)\\s*(?:,?\\s*(?:and|und|ve|&|plus|\\+)|,)?\\s*(\\d+)(?:\\s*(?:${MINUTE})\\b|(?<=\\D[1-5]?\\d)(?![\\d/%'’–—-]|[.,]\\d|\\s*(?:[\\d°º%–—-]|\\p{L})))`;
const DURATION = new RegExp(
  // "every 5 minutes" says how often and "within an hour" how soon, not how long.
  `(\\b(?:every|each|alle|her|within|innerhalb|binnen)\\s+)?(?<![\\d.,/])(?:(\\d+):(\\d\\d)|(${NUMBER}))` +
    `(?:\\s*(?:-|–|—|to|bis|ila|or|oder|veya|ya da)\\s*${NUMBER})?\\s*-?\\s*(?:(${HOUR})|(?:${MINUTE}))\\b(?!-?milch)\\.?` +
    `(\\s+(?:and|und)\\s+(?:1\\s+)?0\\.5\\b)?(?:${AND_MINUTES})?(\\s+(?:1|arayla|icinde)\\b)?`,
  'gu',
);
const DAY = 24 * 60;

/** Every length of time in a text with digits, and where it stands. */
function* durationsIn(digits: string): Generator<{ at: number; minutes: number }> {
  for (const match of digits.matchAll(DURATION)) {
    const [all, other, clockHours, clockMinutes, amount, hours, half, extra, after] = match;
    // Turkish says the same behind it: "5 dakikada bir", "10 dakika arayla", "1 saat içinde".
    if (other || (after && (!/1$/.test(after) || /(?:dakikada|saatte)\s+1$/.test(all)))) continue;
    let minutes = clockHours ? Number(clockHours) * 60 + Number(clockMinutes) : Number(amount!.replace(',', '.'));
    if (!clockHours && hours) minutes = (minutes + (half ? 0.5 : 0)) * 60;
    if (hours && extra) minutes += Number(extra);
    if (minutes >= 1 && minutes <= DAY) yield { at: match.index, minutes: Math.round(minutes) };
  }
}

/** The first length of time a step mentions, in whole minutes: "1 saat 30 dakika" -> 90. The lower end of a range. */
export function minutesIn(text: string): number | undefined {
  for (const { minutes } of durationsIn(withDigits(text))) return minutes;
  return undefined;
}

/** The time a text begins with, as behind "Cook time:", where "1:30" needs no unit. */
export function minutesAt(text: string): number | undefined {
  const digits = withDigits(text).replace(/^(?:(?:ca|circa|approx)\b\.?|(?:etwa|ungefahr|about|around|yaklasik)\b|[\s:~=–-])+/, '');
  for (const { at, minutes } of durationsIn(digits)) if (at === 0) return minutes;
  const clock = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?![\d:]|\s*(?:[ap]\.?m\b|uhr))/.exec(digits);
  return clock ? Number(clock[1]) * 60 + Number(clock[2]) || undefined : undefined;
}

/** "1. Peel the onion", "• Peel the onion" — but not "1.5 cups" or "-18 °C". */
const NUMBERING = /^(?:\d+\s*[.)](?!\d)|[•*·]|[-–](?!\s*\d))\s*/;

export function stepsToText(steps: readonly Step[], lang: Lang): string {
  return steps.map((step) => localise(step.text, lang)).join('\n');
}

/** One step per line. A line that was not touched keeps the timer it had. */
export function stepsFromText(text: string, previous: readonly Step[], lang: Lang): Step[] {
  const known = new Map(previous.map((step) => [localise(step.text, lang).trim(), step]));
  const steps: Step[] = [];
  for (const line of text.split('\n')) {
    const typed = line.trim();
    const before = known.get(typed);
    const said = before ? typed : typed.replace(NUMBERING, '');
    if (!said) continue;
    const timerMinutes = before ? before.timerMinutes : minutesIn(said);
    steps.push({ text: said, ...(timerMinutes ? { timerMinutes } : {}) });
  }
  return steps;
}

/** "ca.", "z. B.", "2.": a full stop that ends no sentence. */
const ABBREVIATED =
  /(?:^|[\s(])(?:ca|min|std|stdn|sek|sec|ggf|evtl|evt|bzw|etc|usw|vb|vs|max|mind|inkl|nr|no|approx|hrs?|tbsp|tsp|oz|lbs?|gr|kg|ml|el|tl|msp|pck|pkg|pkt|stk|bd|gestr|geh|gem|ger|getr|ital|mittl|yk|tk|çk|sb|dk|sn|örn|yakl|yaklaşık|dr|\p{L}|\d{1,2})\.$/iu;
/** A single step shorter than this is one thing to do: "Shake with ice. Strain. Garnish." */
const SHORT = 200;
/** Longer than this, a step does not fit on the screen in cook mode, however its author meant it. */
const LONG = 400;
const ENOUGH = 90;

/** A paragraph in parts of one to three sentences, each with one time to wait at the most. */
function inParts(paragraph: string): string[] {
  const sentences: string[] = [];
  for (const piece of paragraph.split(/(?<=[.!?…][)"“”'’]?)\s+(?=["“„'‘(]?(?:\p{Lu}|\d))/u)) {
    const before = sentences.at(-1);
    if (before !== undefined && ABBREVIATED.test(before)) sentences[sentences.length - 1] = `${before} ${piece}`;
    else sentences.push(piece);
  }
  const parts: string[] = [];
  let full = true;
  for (const sentence of sentences) {
    if (full) parts.push(sentence);
    else parts[parts.length - 1] += ` ${sentence}`;
    const part = parts.at(-1)!;
    full = part.length >= ENOUGH || minutesIn(part) !== undefined;
  }
  // "Umrühren." at the very end belongs to what was just done.
  if (parts.length > 1 && !full && parts.at(-1)!.length < 30) {
    const last = parts.pop()!;
    parts[parts.length - 1] += ` ${last}`;
  }
  return parts;
}

/**
 * A method that was written as one block, or in paragraphs of half a page, in
 * steps that cook mode can show one at a time. Other steps stay as they are.
 */
export function inSteps(steps: readonly string[]): string[] {
  const most = steps.length === 1 ? SHORT : LONG;
  return steps.flatMap((step) => (step.length > most ? inParts(step) : [step]));
}
