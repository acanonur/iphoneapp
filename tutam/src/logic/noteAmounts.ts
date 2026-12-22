/**
 * Amounts inside the note of an ingredient: "2 cups flour, 250 g".
 *
 * Whoever doubles the recipe reads "4 cups flour" and must not find 250 g
 * behind it. So what a note says about the whole amount grows with it. The
 * size of each thing does not: two cans of 400 g become four of 400 g.
 */

import type { Lang, Unit } from '../model/types';
import { parseQuantity, readUnit, UNIT_ALIASES } from './parseIngredient';
import { formatNumber, roundAmount, usesFractions } from './quantity';

/** What may stand in front of an amount: "about 250 g", "+ 2 tbsp", "30 g / 1 oz", "1 stick or 113 g". */
const LEAD =
  /^(?:[\s+/=~≈&()]|(?:about|approx(?:\.|imately)?|roughly|ca\.?|circa|etwa|ungefähr|yaklaşık|total|toplam|insgesamt|plus|minus|or|oder|veya|and|und|ve)(?!\p{L}))+/iu;
/** "200 ml su bardağı ölçüsü", "400 g can": how big the measure is, and not how much to take. */
const OF_THAT_SIZE =
  /^(?:su |çay |kahve )?(?:barda|fincan|cup|glass|mug|tasse|glas|becher|can|tin|jar|dose|kutu|paket|pack)/iu;
const ENDINGS = ['s', 'es', 'n'];

/** "stick" -> "sticks" and "Tassen" -> "Tasse", for the words that `parseIngredient` knows in both forms. */
function inNumber(word: string, isMany: boolean): string {
  // "tbsp" and "lb" are abbreviations and stay as they are, and so does a Turkish "gram".
  if (!/[aeiou]/i.test(word) || /^gram$/i.test(word)) return word;
  const forms = isMany
    ? ENDINGS.map((ending) => word + ending)
    : ENDINGS.filter((ending) => word.endsWith(ending)).map((ending) => word.slice(0, -ending.length));
  const unit = UNIT_ALIASES[word.toLowerCase()];
  return forms.find((form) => unit !== undefined && UNIT_ALIASES[form.toLowerCase()] === unit) ?? word;
}

/** The part of a note between two commas, with every amount it starts with times `factor`. */
function scaledPart(part: string, factor: number, lang: Lang): string {
  // "30g/1oz" and "30 g / 1 oz" are the same.
  let rest = part.replace(/(\p{L})\/(?=\d)/gu, '$1 / ').replace(/\)/g, ' )');
  let done = '';
  for (;;) {
    const lead = LEAD.exec(rest)?.[0] ?? '';
    const amount = rest.slice(lead.length);
    const quantity = parseQuantity(amount);
    const { unit, written, rest: behind } = readUnit(quantity?.rest ?? '');
    if (!quantity || !unit || OF_THAT_SIZE.test(behind)) return done ? (done + rest).replace(/ \)/g, ')') : part;

    const { qty, upTo } = quantity;
    const number = (value: number) =>
      formatNumber(roundAmount(value * factor, unit), lang, { fractions: usesFractions(unit) });
    const space = /^[\d.,\s–-]*\d\p{L}/u.test(amount) ? '' : ' ';
    const [was, is] = [upTo ?? qty, (upTo ?? qty) * factor];
    const word = was > 1 === is > 1 ? written : inNumber(written, is > 1);
    done += `${lead}${number(qty)}${upTo === undefined ? '' : `–${number(upTo)}`}${space}${word}`;
    if (!behind) return done;
    rest = ` ${behind}`;
  }
}

/** Bought as it is, so that the note says how much is in one: "1 can", "1 Becher Sahne", "2 bottles beer". */
const isContainer = (unit: Unit | null, name: string): boolean =>
  unit === 'can' ||
  unit === 'packet' ||
  /^(?:pack|container|carton|box|bottle|jar|tub|tin|bag|block|glas|becher|flasche|beutel|tüte|würfel|şişe|kavanoz|kase|poşet)/i.test(
    name,
  );
/** "4 salmon fillets, 150 g each". */
const EACH = /(?:^|\s)(?:each|apiece|je|jeweils|pro|per|à|her\s+bir\p{L}*|tanesi|adedi)(?!\p{L})/iu;

/** The note of an ingredient for `factor` times as much of it. Without an amount of its own nothing there grows. */
export function scaledNote(
  { qty, unit, name, note }: { qty: number | null; unit: Unit | null; name: string; note: string },
  factor: number,
  lang: Lang,
): string {
  if (factor === 1 || qty === null || isContainer(unit, name) || EACH.test(note)) return note;
  return note
    .split(', ')
    .map((part) => scaledPart(part, factor, lang))
    .join(', ');
}
