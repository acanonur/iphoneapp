/**
 * The form of the editor, apart from its looks: how a recipe becomes the text
 * in its fields, how something imported gets into them, and how the fields
 * become a recipe again.
 *
 * All fields hold plain strings, so that half-typed numbers never end up in
 * the store. Ingredients and steps are one per line.
 */

import type { Found } from '../import/findRecipe';
import { linkIn } from '../import/links';
import type { Category, Kind, Lang, Recipe } from '../model/types';
import { ingredientsFromText, ingredientSource } from './ingredientLine';
import { stepsFromText, stepsToText } from './steps';
import { localise } from './text';

export interface RecipeForm {
  title: string;
  summary: string;
  kind: Kind;
  category: Category;
  servings: string;
  /** The source did not say for how many it is; `servings` is only a guess. */
  servingsGuessed: boolean;
  prep: string;
  cook: string;
  difficulty: '1' | '2' | '3';
  ingredients: string;
  steps: string;
  notes: string;
  alcoholic: boolean;
  source: string;
  /** The name an import put into `title`. Any other name was typed. */
  givenTitle: string;
}

export const BLANK: RecipeForm = {
  title: '',
  summary: '',
  kind: 'food',
  category: 'main',
  servings: '2',
  servingsGuessed: false,
  prep: '10',
  cook: '0',
  difficulty: '1',
  ingredients: '',
  steps: '',
  notes: '',
  alcoholic: false,
  source: '',
  givenTitle: '',
};

export function formOf(recipe: Recipe, lang: Lang): RecipeForm {
  return {
    ...BLANK,
    title: localise(recipe.title, lang),
    summary: localise(recipe.summary, lang),
    kind: recipe.kind,
    category: recipe.category,
    servings: String(recipe.servings),
    prep: String(recipe.prepMinutes),
    cook: String(recipe.cookMinutes),
    difficulty: String(recipe.difficulty) as RecipeForm['difficulty'],
    ingredients: recipe.ingredients.map((ingredient) => ingredientSource(ingredient, lang)).join('\n'),
    steps: stepsToText(recipe.steps, lang),
    notes: localise(recipe.notes, lang),
    alcoholic: recipe.alcoholic ?? false,
    source: recipe.source ?? '',
  };
}

/**
 * The form after an import. `postLine` words the note that names the post when
 * the recipe itself was on another page.
 *
 * What someone began goes on: an empty form takes everything, the half of a
 * recipe gets its other half, and a text pasted because its link would not
 * open keeps that link. A form that holds a whole recipe is filled anew. A
 * link that gave nothing leaves its name and address behind, but never
 * touches a recipe.
 */
export function fillForm(form: RecipeForm, found: Found, postLine: (address: string) => string): RecipeForm {
  const { draft, source } = found;
  const [hasIngredients, hasSteps] = [form.ingredients.trim() !== '', form.steps.trim() !== ''];
  const isEmpty = !hasIngredients && !hasSteps;
  const goesOn = isEmpty || (!(hasIngredients && hasSteps) && (!source || source === form.source));
  const typedTitle = goesOn && form.title !== form.givenTitle ? form.title.trim() : '';

  const title = typedTitle || draft?.title || found.title || (goesOn ? form.title : '');
  const named = { title, givenTitle: typedTitle ? '' : title };
  // A text without a recipe leaves nothing: its first line is hardly the name of a dish.
  if (!draft) return isEmpty && source ? { ...form, ...named, source } : form;

  const [ingredients, steps] = [draft.ingredients.join('\n'), draft.steps.join('\n')];
  if (goesOn && !isEmpty && !(hasIngredients ? ingredients : steps)) {
    return {
      ...form,
      ingredients: form.ingredients.trim() || ingredients,
      steps: form.steps.trim() || steps,
      ...(form.servingsGuessed && draft.servings !== null
        ? { servings: String(draft.servings), servingsGuessed: false }
        : {}),
    };
  }

  const notes = [goesOn ? form.notes.trim() : '', draft.notes, found.via ? postLine(found.via) : ''];
  return {
    ...BLANK,
    ...named,
    summary: (goesOn && form.summary.trim()) || draft.summary,
    kind: draft.kind,
    category: draft.category,
    alcoholic: draft.alcoholic,
    servings: String(draft.servings ?? (draft.kind === 'drink' ? 1 : 4)),
    servingsGuessed: draft.servings === null,
    prep: String(draft.prepMinutes),
    cook: String(draft.cookMinutes),
    ingredients,
    steps,
    notes: [...new Set(notes)].filter(Boolean).join('\n\n'),
    source: source ?? (goesOn ? form.source : ''),
  };
}

/** Whether going from `form` to `next` throws away something typed by hand; `filled` is what the last import wrote. */
export const losesTyped = (form: RecipeForm, filled: RecipeForm, next: RecipeForm): boolean =>
  (['summary', 'ingredients', 'steps', 'notes'] as const).some(
    (part) => form[part].trim() !== '' && form[part] !== filled[part] && !next[part].includes(form[part].trim()),
  );

/** "example.com/soup" -> "https://example.com/soup"; a name or a book stays what it is. */
function sourceFrom(typed: string): string {
  const source = typed.trim();
  return (/^\S+\.[a-z]{2,10}(?:[/?#]\S*)?$/.test(source) && linkIn(source)) || source;
}

function atLeast(least: number, typed: string): number {
  const n = parseInt(typed, 10);
  return Number.isNaN(n) ? least : Math.max(least, n);
}

/** The recipe in the form. `existing` is the one being edited, whose untouched lines and unseen fields are kept. */
export function recipeFrom(form: RecipeForm, id: string, existing: Recipe | undefined, lang: Lang): Recipe {
  const [notes, source] = [form.notes.trim(), sourceFrom(form.source)];
  return {
    id,
    kind: form.kind,
    category: form.category,
    title: form.title.trim(),
    summary: form.summary.trim(),
    servings: atLeast(1, form.servings),
    prepMinutes: atLeast(0, form.prep),
    cookMinutes: atLeast(0, form.cook),
    difficulty: Number(form.difficulty) as Recipe['difficulty'],
    ingredients: ingredientsFromText(form.ingredients, existing?.ingredients ?? [], lang),
    steps: stepsFromText(form.steps, existing?.steps ?? [], lang),
    ...(notes ? { notes } : {}),
    tags: existing?.tags ?? [],
    ...(form.kind === 'drink'
      ? { alcoholic: form.alcoholic, ...(existing?.glass ? { glass: existing.glass } : {}) }
      : {}),
    ...(source ? { source } : {}),
  };
}
