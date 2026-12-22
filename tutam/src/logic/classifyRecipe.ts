/**
 * Food or drink, which kind, and whether there is alcohol in it: the three
 * things a website or a caption never says in a way the app can use.
 *
 * The cook sees the answer in the form and can change it, so a guess is enough
 * for the first two. The third is shown on the recipe as a fact ("alcohol-free"),
 * so there the rule is: when in doubt, it contains alcohol.
 */

import type { Category, Kind } from '../model/types';
import { parseIngredient } from './parseIngredient';
import { fold } from './search';

/** The folded words of the given values (strings or arrays of strings): "Mercimek ÇORBASI" and "corbasi" are alike. */
export function wordsOf(...values: unknown[]): string[] {
  return fold(
    values
      .flat()
      .filter((v): v is string => typeof v === 'string')
      .join(' '),
  )
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
}

/** A word list written as one text, so that it can be read. */
const list = (text: string): readonly string[] => text.split(',').map(fold);

/** What may follow a short term: a plural or a Turkish or German ending. */
const ENDING = /^(?:s|e|n|es|en|i|u|si|su|in|un|li|lu|lar|ler|lari|leri)?$/;

/**
 * A term counts when a word starts with it ("cocktails", "çorbası") or ends with
 * it (German compounds: "Linsensuppe", "Eistee"). Whole-word matching would
 * miss both; plain substring matching would make "steak" a tea. After a short
 * term only an ending may follow, or "cayenne" would be a tea ("çay") and a
 * Sidecar a side dish. A term of several words has to stand there as it is.
 */
function mentions(words: readonly string[], terms: readonly string[]): boolean {
  const all = ` ${words.join(' ')} `;
  return terms.some((term) =>
    term.includes(' ')
      ? all.includes(` ${term} `)
      : words.some(
          (word) =>
            word.endsWith(term) ||
            (word.startsWith(term) && (term.length > 4 || ENDING.test(word.slice(term.length)))),
        ),
  );
}

const DRINK_WORDS = list('drink, beverage, cocktail, getränk, içecek, kokteyl, smoothie, coffee, kaffee, kahve, tea, tee, çay');

/** Names that are a drink wherever they stand in a title. */
const DRINK_NAMES = list(
  `spritz, negroni, mojito, martini, margarita, daiquiri, manhattan, colada, julep, highball, sangria, bowle, limonade,
   limonata, lemonade, milkshake, milchshake, latte, cappuccino, espresso, frappe, frappé, macchiato, salep, ayran,
   şerbet, boza, glühwein, punsch, eierlikör, liqueur, likör, kakao, schorle, kombucha, mocktail`,
);

/** "Whiskey Sour", "Gin Basil Smash": the spirit names the drink. */
const SPIRITS = list(
  `gin, rum, vodka, wodka, votka, whiskey, whisky, viski, bourbon, tequila, mezcal, campari, aperol, vermouth, wermut,
   vermut, prosecco, cachaça, pisco, cin`,
);

/** What makes a drink one for adults, as it stands in a list of ingredients. */
const ALCOHOL: ReadonlySet<string> = new Set([
  ...SPIRITS,
  ...list(
    `rom, wine, wein, rotwein, weißwein, şarap, şarabı, champagne, champagner, şampanya, şampanyası, sekt, cava, cider,
     cidre, beer, bier, bira, birası, liqueur, likör, likörü, eierlikör, cointreau, curaçao, curacao, kahlua, kahlúa,
     baileys, amaretto, brandy, weinbrand, cognac, konyak, kanyak, rakı, ouzo, sherry, port, portwein, absinthe,
     absinth, limoncello, grappa, schnaps, schnapps, korn, cachaca, chartreuse, lillet, sake, soju, jägermeister,
     bitters, angostura, martini, bacardi, malibu, smirnoff, tanqueray, marnier, disaronno, frangelico`,
  ),
]);

/** Named like alcohol and without any: "ginger beer", "white wine vinegar", "0,0 % Bier". */
const SOBER =
  /alcohol[- ]?free|non[- ]?alcoholic|alkoholfrei|alkolsüz|\bvirgin\b|\bmocktail|\b0[.,]0\s*%|(?:ginger|root) beer|malzbier|zencefil birası|apple cider|vinegar|essig|sirke/i;

const DRINK_CATEGORY: readonly (readonly [Category, readonly string[]])[] = [
  ['cocktail', list('cocktail, kokteyl, spritz, negroni, mojito, martini, margarita, daiquiri, manhattan, colada, julep, sangria')],
  ['coffee', list('coffee, kaffee, kahve, latte, cappuccino, espresso, frappe, frappé, macchiato')],
  ['tea', list('tea, tee, çay')],
  ['hot', list('salep, glühwein, punsch, kakao, sıcak, hot chocolate, heiße schokolade')],
];

const FOOD_CATEGORY: readonly (readonly [Category, readonly string[]])[] = [
  ['soup', list('soup, suppe, çorba')],
  ['salad', list('salad, salat, salata')],
  [
    'dessert',
    list(
      `dessert, nachtisch, tatlı, sütlaç, pudding, puding, helva, baklava, tiramisu, mousse, dondurma, ice cream,
       eiscreme, muhallebi, kadayıf, künefe, revani, aşure, trileçe, şekerpare, güllaç, kazandibi, lokma, panna cotta`,
    ),
  ],
  [
    'breakfast',
    list(
      `breakfast, frühstück, kahvaltı, pancake, pankek, pfannkuchen, krep, omelette, omelett, omlet, menemen, granola,
       porridge`,
    ),
  ],
  [
    'baking',
    list(
      `bread, cake, cakes, baking, kuchen, brot, kek, ekmek, cookie, cookies, kurabiye, kurabiyesi, börek, böreği, poğaça,
       çörek, muffin, muffins, brownie, keks, kekse, plätzchen, torte, tart, pastası, yaş pasta, pie, cheesecake, zopf,
       brötchen, scones, waffeln, waffle`,
    ),
  ],
  ['side', list('side, beilage, meze')],
];

export interface RecipeClass {
  kind: Kind;
  category: Category;
  alcoholic: boolean;
}

/** What the title, the ingredient lines and a site's own labels say about a recipe. Keywords count only when the rest is silent. */
export function classifyRecipe(
  title: string,
  lines: readonly string[],
  site: { category?: unknown; keywords?: unknown } = {},
): RecipeClass {
  // Sweet potatoes are no dessert.
  const names = wordsOf(title.replace(/tatlı (?=patates|ekşi|biber)/gi, ''));
  const own = [...names, ...wordsOf(site.category)];
  const ingredients = lines.map(parseIngredient);
  const foodIn = (words: readonly string[]) => FOOD_CATEGORY.find(([, terms]) => mentions(words, terms))?.[0];
  // Whole names only, with a Turkish or plural ending: "şerbeti" is a drink, "şerbetli" a cake soaked in syrup.
  const isDrinkName = (words: readonly string[]) =>
    words.some((word) =>
      DRINK_NAMES.some(
        (name) =>
          word.endsWith(name) ||
          (word.startsWith(name) && /^(?:s|es|n|en|[iu]|s[iu]|n[iu]n)$/.test(word.slice(name.length))),
      ),
    );
  const drinkIn = (words: readonly string[]) => mentions(words, DRINK_WORDS) || isDrinkName(words);
  const poured = ingredients.some((i) => wordsOf(i.name).some((word) => SPIRITS.includes(word)));
  const weighed = ingredients.some((i) => i.unit === 'g' || i.unit === 'kg' || i.unit === 'lb');
  const mixed = poured && !weighed && ingredients.length <= 9;

  let kind: Kind;
  if (foodIn(names) && !isDrinkName(names)) kind = 'food';
  else if (drinkIn(own) || mixed) kind = 'drink';
  else if (foodIn(own)) kind = 'food';
  else kind = mentions(wordsOf(site.keywords), DRINK_WORDS) ? 'drink' : 'food';

  const words = [...own, ...wordsOf(site.keywords)];
  if (kind === 'food') {
    return { kind, category: foodIn(names) ?? foodIn(own) ?? foodIn(words) ?? 'main', alcoholic: false };
  }
  const drinkOf = (from: readonly string[]) => DRINK_CATEGORY.find(([, terms]) => mentions(from, terms))?.[0];
  const category = drinkOf(own) ?? (mixed ? 'cocktail' : undefined) ?? drinkOf(words) ?? 'cold';
  const strong = (line: string) =>
    !SOBER.test(line) && (/\btriple sec\b/i.test(line) || wordsOf(line).some((word) => ALCOHOL.has(word)));
  return { kind, category, alcoholic: !SOBER.test(title) && (category === 'cocktail' || lines.some(strong)) };
}
