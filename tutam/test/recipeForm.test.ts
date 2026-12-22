import { describe, expect, it } from 'vitest';
import type { Found } from '../src/import/findRecipe';
import type { RecipeDraft } from '../src/logic/recipeDraft';
import {
  BLANK,
  fillForm,
  formOf,
  isForm,
  recipeFrom,
  refill,
  unfilled,
  type Filling,
  type RecipeForm,
} from '../src/logic/recipeForm';
import type { Recipe } from '../src/model/types';

const SOUP: RecipeDraft = {
  title: 'Mercimek Çorbası',
  summary: '',
  kind: 'food',
  category: 'soup',
  alcoholic: false,
  servings: 6,
  prepMinutes: 10,
  cookMinutes: 30,
  ingredients: ['1 su bardağı kırmızı mercimek', '1 adet soğan', '6 su bardağı su'],
  steps: ['Soğanı kavurun.', 'Mercimeği ve suyu ekleyip 25 dakika pişirin.'],
  notes: '',
};

const found = (parts: Partial<Found>): Found => ({
  draft: null,
  title: parts.draft?.title ?? '',
  source: null,
  platform: 'web',
  text: '',
  problems: [],
  ...parts,
});
const postLine = (post: string) => `Gönderi: ${post}`;
const fill = (form: RecipeForm, parts: Partial<Found>) => fillForm(form, found(parts), postLine);

const REEL = 'https://www.instagram.com/reel/AbC123/';
const PAGE = 'https://example.com/mercimek-corbasi/';

describe('fillForm', () => {
  it('puts a whole recipe into an empty form', () => {
    expect(fill(BLANK, { draft: SOUP, source: PAGE })).toMatchObject({
      title: 'Mercimek Çorbası',
      category: 'soup',
      servings: '6',
      servingsGuessed: false,
      prep: '10',
      cook: '30',
      ingredients: '1 su bardağı kırmızı mercimek\n1 adet soğan\n6 su bardağı su',
      steps: 'Soğanı kavurun.\nMercimeği ve suyu ekleyip 25 dakika pişirin.',
      source: PAGE,
    });
  });

  it('says when the servings are a guess', () => {
    expect(fill(BLANK, { draft: { ...SOUP, servings: null } })).toMatchObject({ servings: '4', servingsGuessed: true });
    const drink = { ...SOUP, kind: 'drink', category: 'cocktail', servings: null } as const;
    expect(fill(BLANK, { draft: drink })).toMatchObject({ servings: '1', servingsGuessed: true });
  });

  it('prefers a number typed by hand to a guess, and what the source says to both', () => {
    const typed = { ...BLANK, servings: '8', cook: '45' };
    const silent = { ...SOUP, servings: null, prepMinutes: 0, cookMinutes: 0 };
    expect(fill(typed, { draft: silent })).toMatchObject({
      servings: '8',
      servingsGuessed: false,
      prep: '0',
      cook: '45',
    });
    expect(fill(typed, { draft: SOUP })).toMatchObject({ servings: '6', cook: '30' });
    // A guess is no better for having been there before.
    const guessed = fill(BLANK, { draft: { ...silent, steps: [] } });
    expect(fill(guessed, { draft: silent })).toMatchObject({ servings: '4', servingsGuessed: true });
  });

  it('keeps what was typed before: a name, a description, a note', () => {
    const typed = { ...BLANK, title: 'Annemin çorbası', summary: 'Kış için', notes: 'Limonla' };
    expect(fill(typed, { draft: { ...SOUP, summary: 'From the page', notes: 'Dondurulabilir' } })).toMatchObject({
      title: 'Annemin çorbası',
      summary: 'Kış için',
      notes: 'Limonla\n\nDondurulabilir',
    });
  });

  it('notes the post when the recipe was on another page', () => {
    expect(fill(BLANK, { draft: SOUP, source: PAGE, via: REEL }).notes).toBe(`Gönderi: ${REEL}`);
  });

  it('keeps the name and the address of a post without a recipe', () => {
    expect(fill(BLANK, { title: 'En güzel çorba', source: REEL })).toEqual({
      ...BLANK,
      title: 'En güzel çorba',
      givenTitle: 'En güzel çorba',
      // Nobody knows how long it takes.
      prep: '0',
      source: REEL,
    });
  });

  it('takes nothing from a text without a recipe', () => {
    expect(fill(BLANK, { title: 'See you at three' })).toBe(BLANK);
  });

  it('puts the text someone pastes afterwards to the address that would not open', () => {
    const begun = fill(BLANK, { title: 'En güzel çorba', source: REEL });
    expect(fill(begun, { draft: SOUP })).toMatchObject({ title: 'Mercimek Çorbası', source: REEL });
    // A text that never names the dish: the name of the post stays.
    expect(fill(begun, { draft: { ...SOUP, title: '' } })).toMatchObject({ title: 'En güzel çorba', source: REEL });
    // And one without a recipe takes nothing away.
    expect(fill(begun, {})).toMatchObject({ title: 'En güzel çorba', source: REEL });
  });

  it('completes half a recipe', () => {
    const list = fill(BLANK, { draft: { ...SOUP, steps: [], servings: null }, source: REEL });
    const whole = fill(list, { draft: { ...SOUP, title: '', ingredients: [], servings: 6 } });
    expect(whole).toMatchObject({
      title: 'Mercimek Çorbası',
      ingredients: SOUP.ingredients.join('\n'),
      steps: SOUP.steps.join('\n'),
      servings: '6',
      servingsGuessed: false,
      source: REEL,
    });

    const method = fill(BLANK, { draft: { ...SOUP, ingredients: [] }, source: REEL });
    expect(fill(method, { draft: { ...SOUP, steps: [] } })).toMatchObject({
      ingredients: SOUP.ingredients.join('\n'),
      steps: SOUP.steps.join('\n'),
    });
  });

  it('starts anew with another recipe', () => {
    const soup = { ...fill(BLANK, { draft: SOUP, source: PAGE, via: REEL }), title: 'Benim çorbam' };
    const tea: RecipeDraft = {
      ...SOUP,
      title: 'Adaçayı',
      kind: 'drink',
      category: 'tea',
      servings: 2,
      steps: ['Demleyin.'],
    };
    expect(fill(soup, { draft: tea })).toMatchObject({ title: 'Adaçayı', kind: 'drink', notes: '', source: '' });
    // The half of one recipe is not completed with the half of another.
    const list = fill(BLANK, { draft: { ...SOUP, steps: [] }, source: REEL });
    const other = fill(list, { draft: { ...tea, ingredients: [] }, source: PAGE });
    expect(other).toMatchObject({ title: 'Adaçayı', ingredients: '', source: PAGE });
  });

  it('never touches a recipe when a link gives nothing', () => {
    const soup = fill(BLANK, { draft: SOUP });
    expect(fill(soup, { title: 'Something else', source: REEL })).toBe(soup);
    const other = fill(BLANK, { draft: { ...SOUP, title: '' }, source: PAGE });
    expect(fill(other, { title: 'Something else', source: REEL })).toBe(other);
  });

  it('keeps the link that was brought to a recipe typed by hand', () => {
    const typed = { ...BLANK, title: 'Çorba', ingredients: '1 soğan' };
    expect(fill(typed, { title: 'En güzel çorba', source: REEL })).toEqual({ ...typed, source: REEL });
  });
});

describe('refill', () => {
  const tea = { ...SOUP, title: 'Adaçayı', ingredients: ['1 dal adaçayı', '2 su bardağı su'], steps: ['Demleyin.'] };
  const again = (filling: Filling, now: RecipeForm, parts: Partial<Found>, isChoice = false) =>
    refill(filling, now, found(parts), isChoice, postLine);
  const first = again(unfilled(BLANK), BLANK, { draft: { ...SOUP, steps: [] }, source: REEL }).next;

  it('asks before it replaces words typed since the last import', () => {
    const { form } = first.after;
    const other = { draft: tea, source: PAGE };
    expect(again(first, form, other).losesTyped).toBe(false);
    expect(again(first, { ...form, steps: 'Kendi usulüm.' }, other).losesTyped).toBe(true);
    expect(again(first, { ...form, ingredients: `${form.ingredients}\n1 limon` }, other).losesTyped).toBe(true);
    expect(again(first, { ...form, notes: 'Limonla' }, { draft: SOUP, source: REEL }).losesTyped).toBe(false);
  });

  it('still knows words as typed after an import that left them alone', () => {
    const typed = { ...BLANK, ingredients: '1 soğan\n2 havuç', steps: 'Kavurun.' };
    const nothing = again(unfilled(BLANK), typed, { title: 'Bir gönderi', source: REEL }).next;
    expect(nothing.after.form).toEqual({ ...typed, source: REEL });
    expect(again(nothing, nothing.after.form, { draft: tea, source: PAGE }).losesTyped).toBe(true);
  });

  it('goes from one recipe of a page to the next without asking, and keeps the note typed before', () => {
    const typed = { ...BLANK, notes: 'Limonla' };
    const page = { source: PAGE, choices: [SOUP, tea] };
    const soup = again(unfilled(BLANK), typed, { ...page, draft: { ...SOUP, notes: 'Dondurulabilir' } });
    expect(soup.next.after.form.notes).toBe('Limonla\n\nDondurulabilir');
    const other = again(soup.next, soup.next.after.form, { ...page, draft: tea }, true);
    expect(other).toMatchObject({
      losesTyped: false,
      next: { after: { form: { title: 'Adaçayı', notes: 'Limonla' } } },
    });
    // What was typed after the first one is asked about.
    const changed = { ...soup.next.after.form, steps: 'Kendi usulüm.' };
    expect(again(soup.next, changed, { ...page, draft: tea }, true).losesTyped).toBe(true);
  });

  it('takes every word of a form that was put off as typed', () => {
    const { form } = first.after;
    expect(again(unfilled(form, BLANK), form, { draft: tea, source: PAGE }).losesTyped).toBe(true);
  });
});

describe('isForm', () => {
  it('knows a form that went through a file', () => {
    const form = fill(BLANK, { draft: SOUP, source: PAGE });
    expect(isForm(JSON.parse(JSON.stringify(form)))).toBe(true);
    const { steps: _steps, ...lacking } = form;
    for (const other of [undefined, null, 'form', [], {}, lacking, { ...form, alcoholic: 'no' }]) {
      expect(isForm(other)).toBe(false);
    }
  });
});

describe('recipeFrom', () => {
  it('builds a recipe from the strings', () => {
    const form = { ...fill(BLANK, { draft: SOUP, source: PAGE }), servings: '', prep: 'x', notes: '  ' };
    const recipe = recipeFrom(form, 'recipe-1', undefined, 'tr');
    expect(recipe).toMatchObject({
      id: 'recipe-1',
      title: 'Mercimek Çorbası',
      servings: 1,
      prepMinutes: 0,
      cookMinutes: 30,
      difficulty: 1,
      source: PAGE,
      tags: [],
    });
    expect(recipe.ingredients[0]).toEqual({ qty: 1, unit: 'glass', name: 'kırmızı mercimek' });
    expect(recipe.steps[1]).toMatchObject({ timerMinutes: 25 });
    expect(recipe).not.toHaveProperty('notes');
    expect(recipe).not.toHaveProperty('alcoholic');
  });

  it('takes the ounces of a drink for fluid ones, and those of a dish for a weight', () => {
    const unit = (kind: 'food' | 'drink') =>
      recipeFrom({ ...BLANK, kind, ingredients: '2 oz cream' }, 'r', undefined, 'en').ingredients[0]!.unit;
    expect(unit('drink')).toBe('floz');
    expect(unit('food')).toBe('oz');
  });

  it('calls a drink alcohol-free only when somebody said so', () => {
    const drink = { ...SOUP, kind: 'drink', category: 'cold' } as const;
    const recipe = (alcoholic: boolean | null) =>
      recipeFrom(fill(BLANK, { draft: { ...drink, alcoholic } }), 'r', undefined, 'tr');
    expect(recipe(null)).not.toHaveProperty('alcoholic');
    expect(recipe(false)).toMatchObject({ alcoholic: false });
    expect(recipe(true)).toMatchObject({ alcoholic: true });
    // Opened and saved again, it still says nothing.
    const silent = recipe(null);
    expect(recipeFrom(formOf(silent, 'tr'), silent.id, silent, 'tr')).toEqual(silent);
  });

  it('completes an address typed as the source, and leaves names alone', () => {
    const source = (typed: string) => recipeFrom({ ...BLANK, source: typed }, 'r', undefined, 'en').source;
    expect(source(' example.com/soup ')).toBe('https://example.com/soup');
    expect(source('www.example.com')).toBe('https://www.example.com');
    expect(source(REEL)).toBe(REEL);
    expect(source('https://example.com/wiki/Mule_(cocktail)')).toBe('https://example.com/wiki/Mule_(cocktail)');
    for (const name of ['Grandma', 'St.Gallen', 'Das Kochbuch, S. 12', 'Ayşe teyze']) expect(source(name)).toBe(name);
    expect(source('  ')).toBeUndefined();
  });

  it('gives back a recipe that nobody changed', () => {
    const recipe: Recipe = {
      id: 'recipe-2',
      kind: 'drink',
      category: 'cocktail',
      title: 'Paloma',
      summary: 'Greyfurtlu',
      servings: 2,
      prepMinutes: 5,
      cookMinutes: 0,
      difficulty: 2,
      ingredients: [
        { qty: 5, unit: 'cl', name: 'tekila' },
        { qty: 2, upTo: 3, unit: 'leaf', name: 'nane', note: 'taze' },
        { qty: null, unit: null, name: 'buz' },
      ],
      steps: [{ text: 'Karıştırın.' }, { text: 'Bardağı 10 dakika soğutun.', timerMinutes: 15 }],
      notes: 'Tuzla',
      tags: ['quick'],
      alcoholic: true,
      glass: 'highball',
      source: 'Ayşe teyze',
    };
    for (const lang of ['tr', 'en', 'de'] as const) {
      expect(recipeFrom(formOf(recipe, lang), recipe.id, recipe, lang)).toEqual(recipe);
    }
  });
});
