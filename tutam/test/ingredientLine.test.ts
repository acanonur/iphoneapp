import { describe, expect, it } from 'vitest';
import { ingredientLine, ingredientsFromText, ingredientSource, ingredientText } from '../src/logic/ingredientLine';
import { parseIngredient } from '../src/logic/parseIngredient';
import { localise } from '../src/logic/text';
import { LANGS, UNITS, type Ingredient, type Lang } from '../src/model/types';
import { STARTER_RECIPES } from '../src/data/starter';

const metric = { factor: 1, system: 'metric', lang: 'en' } as const;

describe('ingredientLine', () => {
  it('writes household measures in the words of the recipe, whatever the units setting', () => {
    const flour: Ingredient = { qty: 2, unit: 'glass', name: 'un' };
    expect(ingredientLine(flour, { ...metric, lang: 'tr' }).amount).toBe('2 su bardağı');
    expect(ingredientLine(flour, { ...metric, lang: 'tr', system: 'us' }).amount).toBe('2 su bardağı');
    expect(ingredientLine({ ...flour, qty: 1 }, { ...metric, lang: 'de' }).amount).toBe('1 Tasse');
  });

  it('puts a range in the plural of its upper end', () => {
    const garlic: Ingredient = { qty: 1, upTo: 2, unit: 'clove', name: 'garlic' };
    expect(ingredientText(ingredientLine(garlic, metric))).toBe('1–2 cloves garlic');
  });
});

describe('ingredientSource', () => {
  it('writes the line as a cook would, in the reader’s language', () => {
    const line: Ingredient = { qty: 1.5, unit: 'tbsp', name: { en: 'olive oil', tr: 'zeytinyağı', de: 'Olivenöl' } };
    expect(ingredientSource(line, 'en')).toBe('1½ tbsp olive oil');
    expect(ingredientSource(line, 'tr')).toBe('1½ yemek kaşığı zeytinyağı');
    expect(ingredientSource(line, 'de')).toBe('1½ EL Olivenöl');
    expect(ingredientSource({ qty: 1.5, unit: 'kg', name: 'Mehl', note: 'Type 405' }, 'de')).toBe(
      '1,5 kg Mehl, Type 405',
    );
    expect(ingredientSource({ qty: null, unit: null, name: 'salt', note: 'to taste' }, 'en')).toBe('salt, to taste');
  });

  /** Eggs are counted without a word in English and German, so a piece comes back as a bare number. */
  const expected = (ingredient: Ingredient, lang: Lang) =>
    ingredient.unit === 'piece' && lang !== 'tr' ? { ...ingredient, unit: null } : ingredient;

  it('is read back into the same ingredient, for every unit, amount and language', () => {
    const amounts = [
      1 / 8,
      1 / 4,
      1 / 3,
      0.36,
      1 / 2,
      2 / 3,
      3 / 4,
      1,
      1.2,
      1 + 1 / 3,
      1.5,
      2,
      2.25,
      4,
      10,
      12.5,
      250,
      1000,
      1200,
    ];
    for (const lang of LANGS) {
      for (const unit of [...UNITS, null]) {
        for (const qty of amounts) {
          if ((unit === 'g' || unit === 'ml') && Math.round(qty * 100) / 100 !== qty) continue;
          for (const upTo of [undefined, qty * 2]) {
            const ingredient: Ingredient = { qty, ...(upTo ? { upTo } : {}), unit, name: 'Mango', note: 'reif' };
            const source = ingredientSource(ingredient, lang);
            const read = parseIngredient(source);
            const want = expected(ingredient, lang);
            expect({ ...read, qty: null, upTo: null }, source).toEqual({ ...want, qty: null, upTo: null });
            expect(read.qty, source).toBeCloseTo(qty, 2);
            if (upTo) expect(read.upTo, source).toBeCloseTo(upTo, 2);
            else expect(read.upTo, source).toBeUndefined();
          }
        }
      }
    }
  });

  it('is read back with the same amount and words, for every line of the bundled recipes', () => {
    const words = (i: { name: Ingredient['name']; note?: Ingredient['note'] }, lang: Lang) =>
      `${localise(i.name, lang)} ${localise(i.note, lang)}`.replace(/[(),\s]+/g, ' ').trim();
    let lines = 0;
    for (const recipe of STARTER_RECIPES) {
      for (const ingredient of recipe.ingredients) {
        for (const lang of LANGS) {
          lines++;
          const source = ingredientSource(ingredient, lang);
          const read = parseIngredient(source);
          expect([read.qty, read.unit], source).toEqual([ingredient.qty, expected(ingredient, lang).unit]);
          expect(words(read, lang), source).toBe(words(ingredient, lang));
        }
      }
    }
    expect(lines).toBeGreaterThan(300);
  });
});

describe('ingredientsFromText', () => {
  it('leaves every line alone that was not touched', () => {
    for (const recipe of STARTER_RECIPES) {
      for (const lang of LANGS) {
        const text = recipe.ingredients.map((ingredient) => ingredientSource(ingredient, lang)).join('\n');
        const wanted = recipe.ingredients.map(({ note, ...rest }) => ({
          ...rest,
          name: localise(rest.name, lang),
          ...(note ? { note: localise(note, lang) } : {}),
        }));
        expect(ingredientsFromText(text, recipe.ingredients, lang), `${recipe.id} ${lang}`).toEqual(wanted);
      }
    }
  });

  it('reads the lines that are new, and drops the empty ones', () => {
    const before: Ingredient[] = [{ qty: 2, unit: 'piece', name: { en: 'eggs', tr: 'yumurta', de: 'Eier' } }];
    expect(ingredientsFromText('2 adet yumurta\n\n  2-3 su bardağı un, elenmiş ', before, 'tr')).toEqual([
      { qty: 2, unit: 'piece', name: 'yumurta' },
      { qty: 2, upTo: 3, unit: 'glass', name: 'un', note: 'elenmiş' },
    ]);
  });
});
