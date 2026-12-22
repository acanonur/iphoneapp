/**
 * A recipe as the plain text that the share button sends, and the way back.
 *
 * Whoever gets one in a message can hand it to their own Tutam. So it is read
 * by its exact shape here, before the rules for captions see it, and nothing in
 * it has to be guessed. Version 1.0 wrote the same text, without the source and
 * with empty lines where there was no summary.
 */

import { de } from '../i18n/de';
import { en } from '../i18n/en';
import { tr } from '../i18n/tr';
import type { Lang } from '../model/types';
import { classifyRecipe } from './classifyRecipe';
import type { RecipeDraft } from './recipeDraft';

interface PlainRecipe {
  title: string;
  summary: string;
  servings: number;
  ingredients: string[];
  steps: string[];
  notes: string;
  source: string;
}

/** Recipes on their way are written with these words, so changing one makes the texts of older versions unreadable. */
const WORDS = { en, tr, de };

export function recipeText(recipe: PlainRecipe, lang: Lang): string {
  const { 'recipe.ingredients': ingredients, 'recipe.steps': steps, 'recipe.source': source } = WORDS[lang];
  const list = (heading: string, lines: string[]) => (lines.length ? [heading, ...lines].join('\n') : '');
  return [
    recipe.title,
    recipe.summary,
    list(
      `${ingredients} (${recipe.servings})`,
      recipe.ingredients.map((line) => `• ${line}`),
    ),
    list(
      steps,
      recipe.steps.map((step, i) => `${i + 1}. ${step}`),
    ),
    recipe.notes,
    recipe.source && `${source}: ${recipe.source}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const inAnyLanguage = (key: 'recipe.ingredients' | 'recipe.steps' | 'recipe.source') =>
  `(?:${Object.values(WORDS)
    .map((words) => words[key])
    .join('|')})`;
const SHAPE = new RegExp(
  '^(.+)\\n{2,4}(?:(.+)\\n\\n)?' +
    `${inAnyLanguage('recipe.ingredients')} \\((\\d{1,3})\\)\\n((?:• .+(?:\\n|$))+)` +
    `(?:\\n${inAnyLanguage('recipe.steps')}\\n((?:\\d{1,3}\\. .+(?:\\n|$))+))?` +
    '(?:\\n([\\s\\S]+))?$',
);
const SOURCE = new RegExp(`(?:^|\\n\\n)${inAnyLanguage('recipe.source')}: (.+)$`);

/** The recipe in a text that Tutam wrote, and where it was from. Null for any other text. */
export function fromRecipeText(text: string): { draft: RecipeDraft; source: string | null } | null {
  const found = SHAPE.exec(text.replace(/\r\n?/g, '\n').trim());
  if (!found) return null;
  const [, title = '', summary = '', servings, food = '', method = '', rest = ''] = found;
  const linesOf = (block: string, mark: RegExp) =>
    block
      .split('\n')
      .filter(Boolean)
      .map((line) => line.replace(mark, ''));
  const ingredients = linesOf(food, /^• /);
  const draft: RecipeDraft = {
    title,
    summary,
    ...classifyRecipe(title, ingredients),
    servings: Number(servings),
    prepMinutes: 0,
    cookMinutes: 0,
    ingredients,
    steps: linesOf(method, /^\d+\. /),
    notes: rest.replace(SOURCE, '').trim(),
  };
  return { draft, source: SOURCE.exec(rest)?.[1] ?? null };
}
