import { describe, expect, it } from 'vitest';
import {
  inDrink,
  ingredientLine,
  ingredientsFromText,
  ingredientSource,
  ingredientText,
  toBuy,
} from '../src/logic/ingredientLine';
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

  it('scales the amounts in a note along with the rest', () => {
    const twice = (line: string, lang: Lang = 'en') =>
      ingredientLine(parseIngredient(line), { ...metric, lang, factor: 2 }).note;
    expect(twice('2 cups flour (250 g)')).toBe('500 g');
    expect(twice('½ cup (1 stick or 113g) butter, melted')).toBe('melted, 2 sticks or 225g');
    expect(twice('2 tbsp (30 g/1 oz) butter')).toBe('60 g / 2 oz');
    expect(twice('¾ cup + 1 tbsp (200 ml) oil')).toBe('+ 2 tbsp, 400 ml');
    expect(twice('1,5 su bardağı un (yaklaşık 180 gram)', 'tr')).toBe('yaklaşık 360 gram');
    expect(twice('10 g Salz (0,75 TL)', 'de')).toBe('1½ TL');
    expect(twice('2 Möhren (ca. 180-200 g)', 'de')).toBe('ca. 360–400 g');
    expect(ingredientLine(parseIngredient('2 cups flour (250 g)'), metric).note).toBe('250 g');
  });

  it('leaves the size of a single thing alone, and what is no amount', () => {
    for (const line of [
      '2 cans tomatoes, 400 g',
      '1 Becher Sahne, 200 g',
      '4 salmon fillets, 150 g each',
      '4 Lachsfilets, je 150 g',
      '200 g butter, cut into 2 cm cubes',
      '1 su bardağı süt, 200 ml su bardağı ölçüsü',
      '3/4 cup warm water, 110°F',
    ]) {
      const ingredient = parseIngredient(line);
      expect(ingredientLine(ingredient, { ...metric, factor: 2 }).note, line).toBe(ingredient.note);
    }
  });

  it('pours the ounces of a drink', () => {
    const inBar = (line: string, system: 'metric' | 'us') =>
      ingredientText(ingredientLine(inDrink(parseIngredient(line)), { ...metric, system }));
    expect(inBar('2 oz gin', 'metric')).toBe('60 ml gin');
    expect(inBar('2 oz gin', 'us')).toBe('2 fl oz gin');
    expect(inBar('4 oz strawberries', 'us')).toBe('4 oz strawberries');
    expect(inBar('1 oz strawberry syrup', 'metric')).toBe('30 ml strawberry syrup');
  });
});

describe('toBuy', () => {
  const buy = (line: string, options: { factor?: number; system?: 'metric' | 'us' } = {}) =>
    toBuy(ingredientLine(parseIngredient(line), { ...metric, ...options }));

  it('leaves the note behind, which is about cooking', () => {
    expect(buy('200 g butter, at room temperature')).toEqual({ name: 'butter', qty: 200, unit: 'g' });
    expect(buy('2 cans tomatoes, 400 g each')).toEqual({ name: 'tomatoes', qty: 2, unit: 'can' });
    expect(buy('2 tbsp parsley, plus more to serve')).toEqual({ name: 'parsley', qty: 2, unit: 'tbsp' });
  });

  it('adds what the note asks for on top', () => {
    expect(buy('¼ cup + 2 tbsp sugar', { system: 'us' })).toEqual({ name: 'sugar', qty: 0.375, unit: 'cup' });
    expect(buy('¼ cup + 2 tbsp sugar', { factor: 2 })).toEqual({ name: 'sugar', qty: 180, unit: 'ml' });
    expect(buy('500 g flour, plus 50 g for dusting')).toEqual({ name: 'flour', qty: 550, unit: 'g' });
    // Counted already.
    expect(buy('100 g + 50 g sugar')).toEqual({ name: 'sugar', qty: 150, unit: 'g' });
  });

  it('writes down what it cannot add', () => {
    expect(buy('200 g butter, plus 1 tbsp for the pan')).toEqual({
      name: 'butter + 1 tbsp for the pan',
      qty: 200,
      unit: 'g',
    });
    expect(buy('3 eggs, plus 1 yolk')).toEqual({ name: 'eggs + 1 yolk', qty: 3, unit: null });
    expect(buy('1 cup butter, plus 2 tbsp olive oil').name).toBe('butter + 2 tbsp olive oil');
  });

  it('says that the amount is meant for each of several things', () => {
    expect(buy('je 4 EL Sirup und Olivenöl')).toEqual({ name: 'Sirup und Olivenöl (jeweils)', qty: 4, unit: 'tbsp' });
    expect(buy('Butter und Zucker: je 200 g').name).toBe('Butter und Zucker (jeweils)');
    expect(buy('Soy sauce, honey, vinegar: 1 tbsp each').name).toBe('Soy sauce, honey, vinegar (each)');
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
