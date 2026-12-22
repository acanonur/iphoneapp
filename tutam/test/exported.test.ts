import { describe, expect, it } from 'vitest';
import { STARTER_RECIPES } from '../src/data/starter';
import { fromExport, isExport, toExport } from '../src/logic/exported';
import type { Recipe } from '../src/model/types';

const own = (more: object = {}) => ({
  id: 'recipe-1',
  kind: 'food',
  category: 'baking',
  title: 'Kek',
  summary: '',
  servings: 8,
  prepMinutes: 15,
  cookMinutes: 40,
  difficulty: 2,
  ingredients: [
    { qty: 2, unit: 'cup', name: 'un' },
    { qty: 2, upTo: 3, unit: null, name: 'yumurta', note: 'oda sıcaklığında' },
  ],
  steps: [{ text: '180 derecede 40 dakika pişirin.', timerMinutes: 40 }],
  notes: 'Ertesi gün daha güzel.',
  tags: ['quick'],
  source: 'https://example.com/kek',
  ...more,
});
const exported = (recipes: unknown, version?: number) => JSON.stringify({ app: 'tutam', version, recipes });

describe('an export', () => {
  it('comes back as it was, also the recipes in three languages', () => {
    const recipes = [own() as Recipe, ...STARTER_RECIPES];
    const back = fromExport(toExport(recipes), 'tr');
    expect(back).toEqual(
      recipes.map(({ starter: _, favourite: __, createdAt: ___, updatedAt: ____, ...kept }) => ({ ...kept, id: '' })),
    );
    expect(isExport(toExport(recipes))).toBe(true);
  });

  it('of version 1.0 keeps the glass that was meant by a cup', () => {
    const typed = { title: 'Ekmek', ingredients: [{ qty: 2, unit: 'cup', name: 'un' }], source: undefined };
    const unit = (version: number, lang: 'en' | 'tr') =>
      fromExport(exported([own(typed)], version), lang)[0]!.ingredients[0]!.unit;
    expect(unit(1, 'tr')).toBe('glass');
    expect(unit(1, 'en')).toBe('cup');
    expect(unit(2, 'tr')).toBe('cup');
  });

  it('may also be just the list', () => {
    expect(fromExport(JSON.stringify([own()]), 'tr')).toHaveLength(1);
  });

  it('is not made of any other text', () => {
    for (const text of ['', 'Kek', '{', 'null', '42', '{"recipes": 3}', '[null, 1, "Kek", {}, {"title": "Kek"}]']) {
      expect(fromExport(text, 'en'), text).toEqual([]);
    }
    expect(isExport('{"app": "other"}')).toBe(false);
  });
});

describe('a recipe that is not quite as this version writes it', () => {
  const read = (more: object) => fromExport(exported([own(more)], 2), 'en')[0]!;

  it('gets a category that the app can show', () => {
    expect(read({ category: 'bread' })).toMatchObject({ kind: 'food', category: 'main' });
    expect(read({ kind: 'drink', category: 'smoothie' })).toMatchObject({ kind: 'drink', category: 'cold' });
    expect(read({ kind: undefined, category: 'coffee' })).toMatchObject({ kind: 'drink', category: 'coffee' });
  });

  it('gets numbers where it has none, or impossible ones', () => {
    expect(read({ servings: 0, prepMinutes: '15', cookMinutes: null, difficulty: 7 })).toMatchObject({
      servings: 1,
      prepMinutes: 0,
      cookMinutes: 0,
      difficulty: 1,
    });
  });

  it('may have its ingredients and steps in plain lines', () => {
    expect(read({ ingredients: ['200 g flour', '', null, 3], steps: ['Mix.', { text: '' }, {}] })).toMatchObject({
      ingredients: [{ qty: 200, unit: 'g', name: 'flour' }],
      steps: [{ text: 'Mix.' }],
    });
    expect(read({ steps: undefined, tags: undefined, summary: undefined })).toMatchObject({
      steps: [],
      tags: [],
      summary: '',
    });
  });

  it('keeps the word for a measure that this version does not know', () => {
    expect(read({ ingredients: [{ qty: 2, unit: 'pint', name: 'milk' }] }).ingredients).toEqual([
      { qty: 2, unit: null, name: 'pint milk' },
    ]);
  });

  it('is shown in the one language it has', () => {
    expect(read({ title: { tr: 'Kek' } }).title).toBe('Kek');
  });
});
