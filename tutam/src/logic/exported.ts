/**
 * Recipes on their way to another phone: "Export my recipes" writes this text,
 * and "Import recipes" reads it.
 *
 * What comes in may be of another version, or changed by hand. So everything
 * the screens rely on is made sure of here: one recipe in a category that
 * nobody knows would keep the whole app from opening.
 */

import {
  CATEGORIES,
  DRINK_CATEGORIES,
  GLASSES,
  LANGS,
  UNITS,
  type Ingredient,
  type Lang,
  type Recipe,
  type Step,
  type Text,
} from '../model/types';
import { FORMAT, withOwnCups } from './oldCups';
import { parseIngredient } from './parseIngredient';

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const known = <T>(all: readonly T[], value: unknown): T | undefined => all.find((one) => one === value);
const number = (value: unknown, least: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= least ? value : undefined;

/** Words in one language or in all three, and '' for anything else. */
function words(value: unknown): Text {
  if (typeof value === 'string') return value.trim();
  if (!isObject(value)) return '';
  const { en, tr, de } = value;
  const isWhole = LANGS.every((lang) => typeof value[lang] === 'string');
  return isWhole ? { en: String(en), tr: String(tr), de: String(de) } : words(en ?? tr ?? de ?? '');
}

function ingredient(value: unknown): Ingredient | null {
  if (typeof value === 'string') return value.trim() ? parseIngredient(value) : null;
  if (!isObject(value) || !words(value.name)) return null;
  const [name, note, unit, qty] = [
    words(value.name),
    words(value.note),
    known(UNITS, value.unit),
    number(value.qty, 0),
  ];
  const upTo = number(value.upTo, qty ?? 0);
  // A measure from a later version is better read in front of the name than left out.
  const isStrange = typeof value.unit === 'string' && !unit && typeof name === 'string';
  return {
    qty: qty ?? null,
    ...(qty !== undefined && upTo !== undefined ? { upTo } : {}),
    unit: unit ?? null,
    name: isStrange ? `${String(value.unit)} ${name}` : name,
    ...(note ? { note } : {}),
  };
}

function step(value: unknown): Step | null {
  const text = words(isObject(value) && 'text' in value ? value.text : value);
  const timerMinutes = isObject(value) ? number(value.timerMinutes, 1) : undefined;
  return text ? { text, ...(timerMinutes ? { timerMinutes } : {}) } : null;
}

const all = <T>(values: unknown, read: (value: unknown) => T | null): T[] =>
  Array.isArray(values) ? values.map(read).filter((value) => value !== null) : [];

/** A recipe with every part in its place; null when there is no name or no list of ingredients. */
function recipe(value: unknown): Recipe | null {
  if (!isObject(value) || !words(value.title) || !Array.isArray(value.ingredients)) return null;
  const isDrink = value.kind === 'drink' || known(DRINK_CATEGORIES, value.category) !== undefined;
  const [notes, glass, source] = [words(value.notes), known(GLASSES, value.glass), words(value.source)];
  return {
    id: '',
    kind: isDrink ? 'drink' : 'food',
    category: known(CATEGORIES, value.category) ?? (isDrink ? 'cold' : 'main'),
    title: words(value.title),
    summary: words(value.summary),
    servings: number(value.servings, 1) ?? 1,
    prepMinutes: number(value.prepMinutes, 0) ?? 0,
    cookMinutes: number(value.cookMinutes, 0) ?? 0,
    difficulty: known([1, 2, 3] as const, value.difficulty) ?? 1,
    ingredients: all(value.ingredients, ingredient),
    steps: all(value.steps, step),
    ...(notes ? { notes } : {}),
    tags: all(value.tags, (tag) => (typeof tag === 'string' ? tag : null)),
    ...(glass ? { glass } : {}),
    ...(typeof value.alcoholic === 'boolean' ? { alcoholic: value.alcoholic } : {}),
    ...(typeof source === 'string' && source ? { source } : {}),
  };
}

export const toExport = (recipes: Recipe[]): string =>
  JSON.stringify({ app: 'tutam', version: FORMAT, recipes }, null, 2);

/** The recipes in an export; none when the text is something else. `lang` is the language of the app. */
export function fromExport(text: string, lang: Lang): Recipe[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const { recipes, version }: Fields = isObject(parsed) ? parsed : { recipes: parsed };
  const found = all(recipes, recipe);
  return (number(version, 1) ?? 1) < FORMAT ? found.map((one) => withOwnCups(one, lang)) : found;
}

/** Whether a text is an export. The share menu may have cut it short, so its beginning has to do. */
export const isExport = (text: string): boolean => /^\s*\{\s*"app":\s*"tutam"/.test(text);
