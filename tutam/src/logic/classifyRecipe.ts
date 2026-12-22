/**
 * Food or drink, which kind, and whether there is alcohol in it: the three
 * things a website or a caption never says in a way the app can use.
 *
 * The cook sees the answer in the form and can change it, so a guess is enough
 * for the first two. The third is shown on the recipe as a fact, so there the
 * rule is: when in doubt, it contains alcohol, and "alcohol-free" is only what
 * calls itself so.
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

function lastIndex(words: readonly string[], fits: (word: string) => boolean): number {
  let i = words.length - 1;
  while (i >= 0 && !fits(words[i]!)) i--;
  return i;
}

/**
 * A term counts when a word starts with it ("cocktails", "çorbası") or ends with
 * it (German compounds: "Linsensuppe", "Eistee"). Whole-word matching would
 * miss both; plain substring matching would make "steak" a tea. After a short
 * term only an ending may follow, or "cayenne" would be a tea ("çay") and a
 * Sidecar a side dish. A term of several words has to stand there as it is, and
 * one written "=eis" has to be the whole word, or rice ("Reis") would be ice.
 *
 * Returns the place of the last word that counts, -1 when none does.
 */
function lastMention(words: readonly string[], terms: readonly string[]): number {
  const all = ` ${words.join(' ')} `;
  let last = -1;
  for (const term of terms) {
    if (term.startsWith('=')) last = Math.max(last, words.lastIndexOf(term.slice(1)));
    else if (term.includes(' ')) {
      const at = all.lastIndexOf(` ${term} `);
      if (at >= 0) last = Math.max(last, all.slice(0, at + term.length + 1).split(' ').length - 2);
    } else {
      const fits = (word: string) =>
        word.endsWith(term) || (word.startsWith(term) && (term.length > 4 || ENDING.test(word.slice(term.length))));
      last = Math.max(last, lastIndex(words, fits));
    }
  }
  return last;
}

const mentions = (words: readonly string[], terms: readonly string[]) => lastMention(words, terms) >= 0;

const DRINK_WORDS = list('drink, beverage, cocktail, getränk, içecek, kokteyl, smoothie, coffee, kaffee, kahve, tea, tee, çay');

/** Names of mixed drinks. Most have a spirit in them, and all are called cocktails. */
const COCKTAILS = list(
  `spritz, negroni, mojito, martini, margarita, daiquiri, manhattan, colada, julep, sangria, highball, sidecar, mimosa,
   kir royal, bellini, caipirinha, cosmopolitan, gimlet, spritzer, white russian, black russian, bloody mary,
   old fashioned, tom collins, mai tai, gin tonic, gin and tonic, moscow mule, long island, paloma, sazerac,
   boulevardier, aperol sour`,
);

/** Names that are a drink wherever they stand in a title. */
const DRINK_NAMES = list(
  `bowle, limonade, limonata, lemonade, milkshake, milchshake, latte, cappuccino, espresso, frappe, frappé, macchiato,
   salep, ayran, şerbet, boza, glühwein, mulled wine, hot wine, sıcak şarap, hot toddy, grog, eggnog, egg nog, punsch,
   eierlikör, liqueur, likör, kakao, schorle, kombucha, mocktail, hot chocolate, heiße schokolade, sıcak çikolata, =punch,
   golden milk, goldene milch, altın süt, shirley temple`,
);

const POURED_NAMES: readonly string[] = [...DRINK_NAMES, ...COCKTAILS];

/** "Whiskey Sour", "Gin Basil Smash": the spirit names the drink. */
const SPIRITS = list(
  `gin, rum, vodka, wodka, votka, whiskey, whisky, viski, bourbon, tequila, tekila, mezcal, campari, aperol, vermouth,
   wermut, vermut, prosecco, cachaça, pisco, cin, cognac, konyak, kanyak, brandy, weinbrand, champagne, champagner,
   crémant, sekt, cava, lillet`,
);

/** What makes a drink one for adults, as it stands in a list of ingredients. */
const ALCOHOL: ReadonlySet<string> = new Set([
  ...SPIRITS,
  ...list(
    `rom, wine, wein, şarap, şarabı, şampanya, şampanyası, cider, cidre, beer, bier, bira, birası, lager,
     stout, guinness, liqueur, liquor, likör, likörü, cointreau, curaçao, curacao, kahlua, kahlúa, baileys, amaretto,
     calvados, armagnac, metaxa, rakı, rakısı, ouzo, sherry, port, absinthe, absinth, limoncello, grappa, schnaps,
     schnapps, korn, obstler, kirschwasser, himbeergeist, kokosrum, chartreuse, lillet, sake, soju, jägermeister, bitters,
     angostura, martini, bacardi, malibu, smirnoff, tanqueray, marnier, disaronno, frangelico, galliano, drambuie,
     riesling, chardonnay, sauvignon, merlot, burgunder, pinot, moscato, lambrusco, chianti, bordeaux, sangria, eggnog`,
  ),
]);
/** German writes them as one word: "Rotwein", "Kaffeelikör", "Weizenbier" — but not "Schwein". */
const ALCOHOL_COMPOUND = /(?:(?<!sch)wein|likor|schnaps|bier|burgunder|(?<!in)sekt)$/;

/** Named like alcohol and without any: "ginger beer", "white wine vinegar", "0,0 % Bier". */
const SOBER_LINE =
  /alcohol[- ]?free|non[- ]?alcoholic|alkoholfrei|alkolsüz|\b0[.,]0\s*%|(?:ginger|root) (?:beer|ale)|malzbier|ingwerbier|zencefil birası|(?<!hard )apple cider|vinegar|essig|sirke/i;
/** The name of a drink says that there is none in it. Only its ingredients can prove it wrong. */
const SOBER_NAME = /alcohol[- ]?free|non[- ]?alcoholic|alkoholfrei|alkolsüz|\bvirgin\b|mocktail|\bkinder|\b0[.,]0\s*%/i;

const DRINK_CATEGORY: readonly (readonly [Category, readonly string[]])[] = [
  ['cocktail', [...list('cocktail, kokteyl'), ...COCKTAILS]],
  ['coffee', list('coffee, kaffee, kahve, latte, cappuccino, espresso, frappe, frappé, macchiato')],
  ['tea', list('tea, tee, çay')],
  [
    'hot',
    list(
      `salep, glühwein, mulled wine, hot wine, hot toddy, grog, punsch, kakao, sıcak, hot chocolate, heiße schokolade,
       golden milk, goldene milch, altın süt`,
    ),
  ],
];

const FOOD_CATEGORY: readonly (readonly [Category, readonly string[]])[] = [
  ['soup', list('soup, suppe, çorba')],
  ['salad', list('salad, salat, salata')],
  [
    'dessert',
    list(
      `dessert, nachtisch, tatlı, sütlaç, pudding, puding, helva, baklava, tiramisu, mousse, dondurma, ice cream, =eis,
       eiscreme, sorbet, muhallebi, kadayıf, künefe, revani, aşure, trileçe, şekerpare, güllaç, kazandibi, lokma,
       panna cotta, crème brûlée, kompott, komposto, trüffel, truffles`,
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
       brötchen, scones, waffeln, waffle, zimtschnecken, nussschnecken, hefeschnecken, cinnamon rolls, donut, donuts,
       croissant, croissants, lebkuchen, stollen, makronen, macarons, strudel, simit, blondies`,
    ),
  ],
  ['side', list('side, beilage, meze')],
];
/** Food whatever stands beside it: a "Pizza Margarita" is not to be drunk. */
const FOOD_NAMES = list(
  `pizza, burger, sandwich, toast, tost, lasagne, lasagna, spaghetti, nudeln, makarna, risotto, curry, köfte, kebap, kebab,
   pilav, steak, chicken, hähnchen, tavuk, salmon, lachs, somon, schnitzel, braten, gulasch, eintopf, auflauf, marinade`,
);
/** Food when it stands last: "Kakao Kremalı Pasta", "Kahve Sosu". */
const FOOD_LAST = list(
  'pasta, sauce, soße, sosu, sos, glaze, glasur, jam, marmelade, reçel, reçeli, dip, creme, kreması, =eier, =eggs, =bowl',
);

/** Nobody shakes these with ice: a splash of tequila on chicken makes no cocktail. */
const SOLID = list(
  `=butter, tereyağı, mehl, flour, =un, backpulver, baking powder, kabartma, hefe, yeast, =öl, olivenöl, oil, yağ, yağı,
   zwiebel, zwiebeln, onion, onions, soğan, knoblauch, garlic, sarımsak, chicken, hähnchen, tavuk, beef, rind, kıyma,
   shrimp, garnelen, karides, salmon, lachs, somon, nudeln, pasta, makarna, spaghetti`,
);

/**
 * In German and English the dish stands in front: "Milchshake mit Keks", "Pancakes with coffee cream".
 * So it does before one word more: "Linsensuppe & Brot". "Cookies & Cream Milkshake" is a milkshake.
 */
const AND_WITH =
  /\s(?:mit|with|aus|from|auf|on|in|im|vom|für|for|ohne|without|nach|wie|to)\s.*$|\s(?:&|\+|und|and|ve)\s\S+$/iu;

export interface RecipeClass {
  kind: Kind;
  category: Category;
  /** False when it is called alcohol-free; null when nothing speaks of alcohol. */
  alcoholic: boolean | null;
}

/** What the title, the ingredient lines and a site's own labels say about a recipe. Keywords count only when the rest is silent. */
export function classifyRecipe(
  title: string,
  lines: readonly string[],
  site: { category?: unknown; keywords?: unknown } = {},
): RecipeClass {
  // Sweet potatoes are no dessert.
  const plain = title.replace(/tatlı (?=patates|ekşi|biber)/gi, '');
  const names = wordsOf(plain);
  const own = [...names, ...wordsOf(site.category)];
  const ingredients = lines.map(parseIngredient);

  /** The food named last among the words, and where. */
  const foodIn = (words: readonly string[]) => {
    let best: { at: number; category: Category } | null = null;
    for (const [category, terms] of FOOD_CATEGORY) {
      const at = lastMention(words, terms);
      if (at >= 0 && at > (best?.at ?? -1)) best = { at, category };
    }
    return best;
  };
  // Whole names only, with a Turkish or plural ending: "şerbeti" is a drink, "şerbetli" a cake soaked in syrup.
  const drinkNameIn = (words: readonly string[]) =>
    Math.max(
      lastMention(words, POURED_NAMES.filter((name) => /^=|\s/.test(name))),
      lastIndex(words, (word) =>
        POURED_NAMES.some(
          (name) =>
            word.endsWith(name) ||
            (word.startsWith(name) && /^(?:s|es|n|en|[iu]|s[iu]|n[iu]n)$/.test(word.slice(name.length))),
        ),
      ),
    );
  const drinkIn = (words: readonly string[]) => mentions(words, DRINK_WORDS) || drinkNameIn(words) >= 0;
  const named = (terms: readonly string[]) => ingredients.some((i) => mentions(wordsOf(i.name), terms));
  const poured = ingredients.some((i) => wordsOf(i.name).some((word) => SPIRITS.includes(word)));
  const weighed = ingredients.some((i) => i.unit === 'g' || i.unit === 'kg' || i.unit === 'lb');
  const mixed = poured && !weighed && ingredients.length <= 9 && !named(SOLID);

  /** Of two things in a name the last one is the dish: a "Latte Macchiato Torte" is a cake, a "Brownie Milkshake" a drink. */
  const byName = (words: readonly string[]): Kind | null => {
    if (mentions(words, FOOD_NAMES)) return 'food';
    const food = Math.max(foodIn(words)?.at ?? -1, lastMention(words, FOOD_LAST));
    const drink = drinkNameIn(words);
    return food > drink ? 'food' : drink >= 0 ? 'drink' : null;
  };
  const kind: Kind =
    byName(wordsOf(plain.replace(AND_WITH, ''))) ??
    byName(names) ??
    (drinkIn(own) || mixed
      ? 'drink'
      : foodIn(own)
        ? 'food'
        : mentions(wordsOf(site.keywords), DRINK_WORDS)
          ? 'drink'
          : 'food');

  const words = [...own, ...wordsOf(site.keywords)];
  if (kind === 'food') {
    const found = foodIn(wordsOf(plain.replace(AND_WITH, ''))) ?? foodIn(names) ?? foodIn(own) ?? foodIn(words);
    return { kind, category: found?.category ?? 'main', alcoholic: null };
  }
  const drinkOf = (from: readonly string[]) => DRINK_CATEGORY.find(([, terms]) => mentions(from, terms))?.[0];
  const category = drinkOf(own) ?? (mixed ? 'cocktail' : undefined) ?? drinkOf(words) ?? 'cold';
  const strong = (line: string) =>
    !SOBER_LINE.test(line) &&
    (/\btriple sec\b|\bmaraschino\b(?!.{0,3}(?:cherr|kirsch|kiraz))/i.test(line) ||
      wordsOf(line).some((word) => ALCOHOL.has(word) || ALCOHOL_COMPOUND.test(word)));
  const isSober = SOBER_NAME.test(title);
  const isStrong = lines.some(strong) || (!isSober && (category === 'cocktail' || strong(title)));
  return { kind, category, alcoholic: isStrong || (isSober ? false : null) };
}
