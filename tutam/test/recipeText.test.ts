import { describe, expect, it } from 'vitest';
import { STARTER_RECIPES } from '../src/data/starter';
import { findRecipe } from '../src/import/findRecipe';
import { ingredientLine, ingredientsFromText, ingredientText } from '../src/logic/ingredientLine';
import { fromRecipeText, recipeText } from '../src/logic/recipeText';
import { localise } from '../src/logic/text';
import { LANGS, type Lang, type Recipe } from '../src/model/types';

/** The recipe as the page shows it, and as its share button takes it from there. */
function shown(recipe: Recipe, lang: Lang) {
  const words = (text: Recipe['title'] | undefined) => localise(text, lang);
  return {
    title: words(recipe.title),
    summary: words(recipe.summary),
    servings: recipe.servings,
    ingredients: recipe.ingredients.map((line) =>
      ingredientText(ingredientLine(line, { factor: 1, system: 'metric', lang })),
    ),
    steps: recipe.steps.map(({ text }) => words(text)),
    notes: words(recipe.notes),
    source: 'https://example.com/recipe',
  };
}
const offline = () => Promise.reject(new Error('nothing to load'));

describe('a recipe on its way from one Tutam to another', () => {
  it('arrives as it was sent, in every language', async () => {
    for (const lang of LANGS) {
      for (const recipe of STARTER_RECIPES) {
        const sent = shown(recipe, lang);
        const { source, ...rest } = sent;
        const found = await findRecipe({ text: recipeText(sent, lang) }, offline);
        expect(found).toMatchObject({ draft: rest, title: rest.title, source, problems: [] });
      }
    }
  });

  it('is understood line by line when it is saved', () => {
    for (const lang of LANGS) {
      for (const recipe of STARTER_RECIPES) {
        const { ingredients } = shown(recipe, lang);
        const saved = ingredientsFromText(ingredients.join('\n'), [], lang);
        const again = saved.map((line) => ingredientText(ingredientLine(line, { factor: 1, system: 'metric', lang })));
        // "roter Wermut (süß)" may come back as "roter Wermut, süß".
        const plain = (line: string) => line.replace(/ \((.+?)\)/g, ', $1');
        expect(again.map(plain)).toEqual(ingredients.map(plain));
      }
    }
  });

  it('is read as version 1.0 wrote it, with or without a summary', () => {
    const lines = (summary: string) => [
      'Menemen',
      '',
      summary,
      '',
      'Malzemeler (2)',
      '• 3 yumurta',
      '• tuz, haşlama suyu için',
      '',
      'Hazırlanışı',
      '1. Domatesleri soyun.',
      '2. Yumurtaları kırın.',
      '',
      'Sıcak servis edin.',
    ];
    for (const summary of ['', 'Kahvaltı klasiği.']) {
      expect(fromRecipeText(lines(summary).join('\n'))).toEqual({
        draft: expect.objectContaining({
          title: 'Menemen',
          summary,
          servings: 2,
          ingredients: ['3 yumurta', 'tuz, haşlama suyu için'],
          steps: ['Domatesleri soyun.', 'Yumurtaları kırın.'],
          notes: 'Sıcak servis edin.',
        }),
        source: null,
      });
    }
  });

  it('says so when the method was never written', async () => {
    const text = recipeText(
      { title: 'Ayran', summary: '', servings: 1, ingredients: ['200 g yoğurt'], steps: [], notes: '', source: '' },
      'tr',
    );
    expect(await findRecipe({ text }, offline)).toMatchObject({ draft: { title: 'Ayran' }, problems: ['noSteps'] });
  });

  it('leaves the texts of others to the rules for captions', () => {
    expect(fromRecipeText('Pancakes\n\nIngredients\n• 2 eggs\n\nMethod\n1. Whisk.')).toBeNull();
    expect(fromRecipeText('Pancakes\n\nIngredients (4)\n- 2 eggs\n\nMethod\n1. Whisk.')).toBeNull();
  });
});

describe('texts that are no recipe', () => {
  it('knows an export, also one that the share menu cut short', async () => {
    const text = JSON.stringify({ app: 'tutam', version: 2, recipes: STARTER_RECIPES.slice(0, 2) }, null, 2);
    for (const some of [text, text.slice(0, 500)]) {
      expect(await findRecipe({ text: some }, offline)).toMatchObject({ draft: null, problems: ['export'] });
    }
  });

  it('does not make a recipe of the codes in a formatted document', async () => {
    const text = "{\\rtf1\\ansi\\f0\\b\\fs24 \\cf0 Omas Apfelkuchen\\\n3 \\'c4pfel\\\n200 g Mehl\\\n100 g Zucker\\\n}";
    expect(await findRecipe({ text }, offline)).toMatchObject({ draft: null, problems: ['nothing'] });
  });
});
