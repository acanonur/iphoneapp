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
import { inDrink, ingredientsFromText, ingredientSource } from './ingredientLine';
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
  /** Nobody has said that it is alcohol-free; `alcoholic` is off only because nothing speaks of alcohol. */
  alcoholGuessed: boolean;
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
  alcoholGuessed: false,
  source: '',
  givenTitle: '',
};

/** Whether this is a form, as a file gives it back. */
export const isForm = (value: unknown): value is RecipeForm =>
  typeof value === 'object' &&
  value !== null &&
  Object.entries(BLANK).every(([part, blank]) => typeof (value as Record<string, unknown>)[part] === typeof blank);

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
    alcoholGuessed: recipe.alcoholic === undefined,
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
 * link that gave nothing leaves its name and address in an empty form, and
 * only its address with a recipe that was typed by hand.
 */
export function fillForm(form: RecipeForm, found: Found, postLine: (address: string) => string): RecipeForm {
  const { draft, source } = found;
  const [hasIngredients, hasSteps] = [form.ingredients.trim() !== '', form.steps.trim() !== ''];
  const isEmpty = !hasIngredients && !hasSteps;
  const goesOn = isEmpty || (!(hasIngredients && hasSteps) && (!source || source === form.source));
  const typedTitle = goesOn && form.title !== form.givenTitle ? form.title.trim() : '';

  const title = typedTitle || draft?.title || found.title || (goesOn ? form.title : '');
  const named = { title, givenTitle: typedTitle ? '' : title };
  if (!draft) {
    // A text without a recipe leaves nothing: its first line is hardly the name of a dish.
    if (!source) return form;
    // Nobody said that it takes ten minutes.
    if (isEmpty) return { ...form, ...named, source, prep: form.prep === BLANK.prep ? '0' : form.prep };
    return form.source || form.givenTitle ? form : { ...form, source };
  }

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

  /** A number set by hand, for where the source gives none. */
  const typed = (part: 'servings' | 'prep' | 'cook'): string =>
    goesOn && !form.servingsGuessed && form[part] !== BLANK[part] ? form[part].trim() : '';
  const notes = [goesOn ? form.notes.trim() : '', draft.notes, found.via ? postLine(found.via) : ''];
  return {
    ...BLANK,
    ...named,
    summary: (goesOn && form.summary.trim()) || draft.summary,
    kind: draft.kind,
    category: draft.category,
    alcoholic: draft.alcoholic ?? false,
    alcoholGuessed: draft.alcoholic === null,
    servings: String(draft.servings ?? (typed('servings') || (draft.kind === 'drink' ? 1 : 4))),
    servingsGuessed: draft.servings === null && !typed('servings'),
    prep: String(draft.prepMinutes || typed('prep') || 0),
    cook: String(draft.cookMinutes || typed('cook') || 0),
    ingredients,
    steps,
    notes: [...new Set(notes)].filter(Boolean).join('\n\n'),
    source: source ?? (goesOn ? form.source : ''),
  };
}

/** A form, and what imports wrote into it: where the two differ, the words were typed by hand. */
interface Stage {
  form: RecipeForm;
  written: RecipeForm;
}

/** The form before and after the last import, to tell its words from the cook's. */
export interface Filling {
  before: Stage;
  after: Stage;
}

/** Before any import. With `BLANK` for `written`, every word in the form counts as typed. */
export const unfilled = (form: RecipeForm, written: RecipeForm = form): Filling => ({
  before: { form, written },
  after: { form, written },
});

/** The fields with words typed by hand, and whether they are still there in `next`. */
const typedParts = (form: RecipeForm, written: RecipeForm, next: RecipeForm) =>
  (['summary', 'ingredients', 'steps', 'notes'] as const)
    .filter((part) => form[part].trim() !== '' && form[part] !== written[part])
    .map((part) => ({ part, stays: next[part].includes(form[part].trim()) }));

/**
 * The next filling of the form that now reads `now`, and whether it throws away
 * something typed by hand. `isChoice` is for another recipe of the same page: it
 * starts from the form that the first one found.
 */
export function refill(
  { before, after }: Filling,
  now: RecipeForm,
  found: Found,
  isChoice: boolean,
  postLine: (address: string) => string,
): { next: Filling; losesTyped: boolean } {
  const from = isChoice ? before : { form: now, written: after.written };
  const form = fillForm(from.form, found, postLine);
  const written = { ...form };
  // Typed words that stay in the form are still the cook's.
  for (const { part, stays } of typedParts(from.form, from.written, form))
    if (stays) written[part] = from.written[part];
  return {
    next: { before: from, after: { form, written } },
    losesTyped: typedParts(now, isChoice ? after.form : after.written, form).some(({ stays }) => !stays),
  };
}

/** "example.com/soup" -> "https://example.com/soup"; an address, a name or a book stays what it is. */
function sourceFrom(typed: string): string {
  const source = typed.trim();
  const isAddress = !/^https?:/i.test(source) && /^\S+\.[a-z]{2,10}(?:[/?#]\S*)?$/.test(source);
  return (isAddress && linkIn(source)) || source;
}

function atLeast(least: number, typed: string): number {
  const n = parseInt(typed, 10);
  return Number.isNaN(n) ? least : Math.max(least, n);
}

/** The recipe in the form. `existing` is the one being edited, whose untouched lines and unseen fields are kept. */
export function recipeFrom(form: RecipeForm, id: string, existing: Recipe | undefined, lang: Lang): Recipe {
  const [notes, source] = [form.notes.trim(), sourceFrom(form.source)];
  const ingredients = ingredientsFromText(form.ingredients, existing?.ingredients ?? [], lang);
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
    ingredients: form.kind === 'drink' ? ingredients.map(inDrink) : ingredients,
    steps: stepsFromText(form.steps, existing?.steps ?? [], lang),
    ...(notes ? { notes } : {}),
    tags: existing?.tags ?? [],
    ...(form.kind === 'drink'
      ? {
          ...(form.alcoholGuessed ? {} : { alcoholic: form.alcoholic }),
          ...(existing?.glass ? { glass: existing.glass } : {}),
        }
      : {}),
    ...(source ? { source } : {}),
  };
}
