/**
 * Version 1.0 knew only one cup: "2 su bardağı", "2 Tassen" and "2 cups" were
 * all kept as `cup`. Since 1.1 that is the American cup, and the one from the
 * cupboard is a `glass`. What 1.0 left behind, on the phone or in an export, is
 * brought up to date here.
 */

import type { Lang, Recipe, Unit } from '../model/types';

/** How recipes are written down, on the phone and in an export. Version 1.0 was 1. */
export const FORMAT = 2;

/** Hardly a Turkish or German list of ingredients does without one of these letters, and no English one has them. */
const OWN_LETTERS = /[çğışöüäß]/i;

export const toGlass = <T extends { unit: Unit | null }>(item: T): T =>
  item.unit === 'cup' ? { ...item, unit: 'glass' } : item;

/** The recipe with the cup its author meant. What was typed is in the language of the app; a web page can be in any. */
export function withOwnCups(recipe: Recipe, lang: Lang): Recipe {
  const maybeAmerican = lang === 'en' || Boolean(recipe.source);
  if (maybeAmerican && !OWN_LETTERS.test(JSON.stringify([recipe.title, recipe.ingredients]))) return recipe;
  return { ...recipe, ingredients: recipe.ingredients.map(toGlass) };
}
