import type { Ingredient, Lang } from '../model/types';
import { scaledNote } from './noteAmounts';
import { parseIngredient, parseQuantity, readUnit } from './parseIngredient';
import { baseFactor, displayQuantity, formatNumber, unitFamily, usesFractions, type UnitSystem } from './quantity';
import { localise } from './text';
import { unitLabel } from './units';

export interface IngredientLine {
  /** "300 g", "1½ cups", "2", or "" for "to taste". */
  amount: string;
  name: string;
  note: string;
  /** The scaled, converted quantity behind `amount`, for the shopping list; the upper end of a range. */
  qty: number | null;
  unit: Ingredient['unit'];
}

/** One ingredient as it should be read: scaled to the servings, in the chosen units and language. */
export function ingredientLine(
  ingredient: Ingredient,
  options: { factor: number; system: UnitSystem; lang: Lang },
): IngredientLine {
  const shown = displayQuantity(ingredient, options);
  const label = unitLabel(shown.unit, shown.qty, options.lang);
  const name = localise(ingredient.name, options.lang);
  const note = localise(ingredient.note, options.lang);
  return {
    amount: [shown.text, label].filter(Boolean).join(' '),
    name,
    note: scaledNote({ ...ingredient, name, note }, options.factor, options.lang),
    qty: shown.qty,
    unit: shown.unit,
  };
}

/** A recipe as plain text, for sharing into a message. */
export function ingredientText(line: IngredientLine): string {
  return [line.amount, line.name].filter(Boolean).join(' ') + (line.note ? `, ${line.note}` : '');
}

/** "+ 2 tbsp", "plus 50 g for dusting": more of the same, and not a note about cooking. */
const MORE = /^(?:\+|plus)\s*(?=[\d½⅓⅔¼¾⅛⅜⅝⅞])(.+)$/iu;
/** What it is for may stand behind the amount. Anything else there is another thing to buy. */
const WHAT_FOR = /^(?:$|(?:for|to|zum|zur|für)\s|.*\siçin$)/iu;

/** "je 200 g Butter und Zucker": without this word the list would ask for half of it. */
const OF_EACH = /^(?:jeweils|each|her birinden)$/;

/** What a line of a recipe puts on the shopping list: its note stays behind, but for what the cook needs more of. */
export function toBuy({ name, note, qty, unit }: IngredientLine): Pick<IngredientLine, 'name' | 'qty' | 'unit'> {
  let sum = qty;
  let words = name;
  for (const part of note.split(', ')) {
    if (OF_EACH.test(part)) words += ` (${part})`;
    const more = MORE.exec(part)?.[1];
    const amount = more && parseQuantity(more);
    if (!amount) continue;
    const { unit: other, rest } = readUnit(amount.rest);
    const [one, two] = [unit && baseFactor(unit), other && baseFactor(other)];
    if (sum !== null && one && two && unitFamily(unit!) === unitFamily(other!) && WHAT_FOR.test(rest)) {
      sum += ((amount.upTo ?? amount.qty) * two) / one;
    } else words += ` + ${more}`;
  }
  return { name: words, qty: sum, unit };
}

const POURED =
  /juice|syrup|liqueur|schnapps|brandy|nectar|pur[eé]e|cordial|milk|cream|water|soda|beer|ale|cider|wine|tea|coffee/i;
const WEIGHED =
  /berr(?:y|ies)|cherr(?:y|ies)|mango|pineapple|banana|peach|apple|melon|grapes|cucumber|ginger|leaves|chocolate|cocoa|powder|sugar|fruit|beans|\bice\b/i;

/** "2 oz gin": behind a bar an ounce is poured, and only something like fruit or ice is weighed. */
export function inDrink(ingredient: Ingredient): Ingredient {
  const name = localise(ingredient.name, 'en');
  const isWeighed = WEIGHED.test(name) && !POURED.test(name);
  return ingredient.unit === 'oz' && !isWeighed ? { ...ingredient, unit: 'floz' } : ingredient;
}

/** A number as typed: "1½" or "1,5", never rounded to something else than it was. */
function written(qty: number, unit: Ingredient['unit'], lang: Lang): string {
  if (usesFractions(unit)) {
    // "⅓" for 0.33, but not "⅜" for 0.36: that would be another amount when it is read back.
    const text = formatNumber(qty, lang, { fractions: true });
    if (Math.abs((parseQuantity(text)?.qty ?? 0) - qty) < 0.005) return text;
  }
  // Three decimals behind a point would read as thousands in front of g and ml.
  const places = unit === 'g' || unit === 'ml' ? 100 : 1000;
  const text = String(Math.round(qty * places) / places);
  return lang === 'en' ? text : text.replace('.', ',');
}

/**
 * An ingredient as one line of the editor: "2–3 cloves garlic, crushed".
 *
 * Written in the words of the reader's language, not scaled and not converted.
 * `parseIngredient` reads every such line back into the same ingredient.
 */
export function ingredientSource(ingredient: Ingredient, lang: Lang): string {
  const { qty, upTo, unit } = ingredient;
  const amount =
    qty === null
      ? ''
      : written(qty, unit, lang) + (upTo !== undefined && upTo > qty ? `–${written(upTo, unit, lang)}` : '');
  const note = localise(ingredient.note, lang);
  const line = [amount, qty === null ? '' : unitLabel(unit, upTo ?? qty, lang), localise(ingredient.name, lang)];
  return line.filter(Boolean).join(' ') + (note ? `, ${note}` : '');
}

/**
 * The ingredients in the editor's text, one per line.
 *
 * A line that was not touched stays the ingredient it was. That is safer than
 * reading it again: "feta (from sheep's milk), in one slice" can be taken
 * apart in more than one way.
 */
export function ingredientsFromText(text: string, previous: readonly Ingredient[], lang: Lang): Ingredient[] {
  const known = new Map(previous.map((ingredient) => [ingredientSource(ingredient, lang).trim(), ingredient]));
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const before = known.get(line);
      if (!before) return parseIngredient(line);
      const note = localise(before.note, lang);
      const { note: _, ...rest } = before;
      return { ...rest, name: localise(before.name, lang), ...(note ? { note } : {}) };
    });
}
