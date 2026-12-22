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

const textOf = (values: readonly unknown[]): string =>
  fold(
    values
      .flat()
      .filter((v): v is string => typeof v === 'string')
      .join(' '),
  );

/** The folded words of the given values (strings or arrays of strings): "Mercimek ÇORBASI" and "corbasi" are alike. */
export function wordsOf(...values: unknown[]): string[] {
  return textOf(values)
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

/** Names of drinks. */
const DRINK_NAMES = list(
  `bowle, limonade, limonata, lemonade, milkshake, milchshake, latte, cappuccino, espresso, frappe, frappé, macchiato,
   salep, sahlep, ıhlamur, ayran, şerbet, boza, glühwein, mulled wine, hot wine, sıcak şarap, hot toddy, grog, eggnog,
   egg nog, punsch, eierlikör, liqueur, likör, kakao, schorle, kombucha, mocktail, hot chocolate, heiße schokolade,
   sıcak çikolata, =punch, golden milk, goldene milch, altın süt, shirley temple, glögg, limoncello, irish cream, cider,
   cidre, cold brew, =chai, lassi, horchata, root beer, ginger beer, butterbeer, shake, =float, =shot, =shots, =juice,
   saft, radler, cordial, barley water, lemon squash, orange squash, meyve suyu, portakal suyu, elma suyu, nar suyu,
   havuç suyu, vişne suyu`,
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
     schnapps, korn, doppelkorn, obstler, kirschwasser, himbeergeist, kokosrum, chartreuse, lillet, sake, soju,
     jägermeister, bitters, angostura, martini, bacardi, malibu, smirnoff, tanqueray, marnier, disaronno, frangelico,
     galliano, drambuie, strega, sambuca, aquavit, akvavit, fernet, averna, ramazzotti, chambord, midori, cynar, jameson,
     hennessy, pimm, pils, pilsner, pilsener, kölsch, ale, riesling, chardonnay, sauvignon, merlot, burgunder,
     pinot, moscato, lambrusco, chianti, bordeaux, sangria, eggnog, alcohol, alkohol, alkol, weingeist, everclear`,
  ),
]);
/** German writes them as one word: "Rotwein", "Kaffeelikör", "Weizenbier" — but not "Schwein". */
const ALCOHOL_COMPOUND = /(?:(?<!sch)wein|likor|schnaps|bier|burgunder|(?<!in)sekt)$/;

/** Names of two words, which mean something else in part: "triple sec", "crème de cassis". */
const ALCOHOL_PAIR =
  /\btriple sec\b|\bmaraschino\b(?!.{0,3}(?:cherr|kirsch|kiraz))|\bcreme de (?:cassis|menthe|cacao|mure|violette|peche|framboise)\b/;

/** Named like alcohol and without any: "ginger beer", "white wine vinegar", "0,0 % Bier". */
const SOBER_LINE =
  /alcohol[- ]?free|non[- ]?alcoholic|alkoholfrei|alkolsuz|(?:ohne|without|no|kein) al[ck]ohol|\b0[.,]0\s*%|(?:ginger|root) (?:beer|ale)|malzbier|ingwerbier|zencefil birasi|(?<!hard )apple cider|vinegar|essig|sirke/;
/** The name of a drink, or its place on the site, says that there is none in it. Only its ingredients can prove it wrong. */
const CALLED_SOBER =
  /alcohol[- ]?free|non[- ]?alcoholic|alkoholfrei|alkolsuz|(?:ohne|without|no|kein) al[ck]ohol|mocktail|\b0[.,]0\s*%/;
const SOBER_NAME = /\bvirgin\b|\bkinder/;
/** A shelf with nothing else on it. "Cocktails & Mocktails" holds both, and proves neither. */
const SOBER_SHELF = /^(?:(?:alkoholfreie?[rns]?|alkolsuz|non[- ]?alcoholic|alcohol[- ]?free)\s+[a-z]+|mocktails?)$/;
/** "Rotwein oder alkoholfreier Glühwein": of two things to choose from each counts on its own. */
const OR = /[\s(](?:oder|or|veya|ya da|bzw\.?|alternativ\w*|wahlweise)\s/;

/**
 * Bourbon vanilla is no whiskey, "cin mısır" is popcorn, "bira mayası" yeast, a "Käseplatte" no latte, and "1 çay
 * bardağı" a measure.
 */
const MISLEADING =
  /\blokum gibi\b|\bmuslim\w*|bourbon(?=[\s-]{0,3}vanill)|(?<=vanill[a-z]{0,12}\s?[,(]\s?)bourbon|\bcin (?=misir|biber)|\bbira (?=mayas)|platten?\b|\b(?:cay|kahve) (?=bardag|kasig|fincan)|cocktail(?=[ -]?(?:tomate|wurst|kirsche|spiess|gurke|cherr))|\btatli (?=patates|eksi|biber)|\b(?:peanut|almond|cashew|nut) butter\b|\byagl?[iı] (?=sut)/g;
const plainly = (...values: unknown[]) => textOf(values).replace(MISLEADING, ' ');
/** "rum extract", "Rum-Aroma", "champagne vinegar": nobody mixes a drink with it. */
const NOT_POURED = /aroma|extra[kc]t|essen[cz]|esans|flavou?r|vinegar|essig|sirke/;

const DRINK_CATEGORY: readonly (readonly [Category, readonly string[]])[] = [
  ['cocktail', [...list('cocktail, kokteyl'), ...COCKTAILS]],
  ['coffee', list('coffee, kaffee, kahve, latte, cappuccino, espresso, frappe, frappé, macchiato, cold brew')],
  ['tea', list('tea, tee, çay, =chai')],
  [
    'hot',
    list(
      `salep, sahlep, ıhlamur, glühwein, glögg, mulled wine, hot wine, hot toddy, grog, punsch, kakao, sıcak,
       hot chocolate, heiße schokolade, golden milk, goldene milch, altın süt`,
    ),
  ],
];

const FOOD_CATEGORY: readonly (readonly [Category, readonly string[]])[] = [
  [
    'soup',
    list('soup, suppe, çorba, chowder, minestrone, borscht, borschtsch, gazpacho, bisque, broth, tarhana, ezogelin'),
  ],
  ['salad', list('salad, salat, salata, tabbouleh, taboulé, =kısır')],
  [
    'dessert',
    list(
      `dessert, nachtisch, tatlı, sütlaç, pudding, puding, helva, baklava, tiramisu, mousse, dondurma, ice cream, =eis,
       eiscreme, sorbet, muhallebi, kadayıf, künefe, revani, aşure, trileçe, şekerpare, güllaç, kazandibi, lokma,
       panna cotta, crème brûlée, kompott, komposto, trüffel, truffles, pavlova, =crumble, cobbler, custard, meringue,
       meringues, eton mess, sundae, parfait, gelato, popsicles, grütze, milchreis, kaiserschmarrn, kaiserschmarren,
       supangle, keşkül, magnolia, lokum, trifle, =truf, =trüf, affogato, vanilleeis, kaffeeeis`,
    ),
  ],
  [
    'breakfast',
    list(
      `breakfast, frühstück, kahvaltı, pancake, pankek, pfannkuchen, krep, omelette, omelett, omlet, menemen, granola,
       porridge, müsli, müesli, overnight oats, oatmeal, french toast, rührei, scrambled eggs, eggs benedict, =pişi`,
    ),
  ],
  [
    'baking',
    list(
      `bread, cake, cakes, baking, kuchen, brot, kek, ekmek, cookie, cookies, kurabiye, kurabiyesi, börek, böreği, poğaça,
       çörek, muffin, muffins, brownie, keks, kekse, plätzchen, torte, tart, pastası, yaş pasta, pie, cheesecake, zopf,
       brötchen, scones, waffeln, waffle, zimtschnecken, nussschnecken, hefeschnecken, cinnamon rolls, donut, donuts,
       croissant, croissants, lebkuchen, stollen, makronen, macarons, strudel, simit, blondies, =buns, dinner rolls,
       bread rolls, brioche, focaccia, ciabatta, sourdough, baguette, =bagels, =crumpets, =pretzels, brezeln, brezn,
       eclair, eclairs, =ekler, danish pastry, danish pastries, shortbread, flapjack, flapjacks, gingerbread, biscotti,
       madeleine, madeleines, macaroons, gugelhupf, banana loaf, =naan, =açma, kipferl, profiterol, windbeutel, =krapfen,
       faschingskrapfen`,
    ),
  ],
  [
    'side',
    list(
      `=side, =sides, beilage, meze, hummus, =humus, cacık, haydari, tzatziki, tsatsiki, zaziki, muhammara, baba ganoush,
       babagannuş, guacamole, coleslaw, turşu, turşusu, pickles, french fries, bratkartoffeln, kartoffelpüree,
       mashed potatoes`,
    ),
  ],
];
/** Food whatever stands beside it: a "Pizza Margarita" is not to be drunk. */
const FOOD_NAMES = list(
  `pizza, burger, sandwich, toast, tost, lasagne, lasagna, spaghetti, nudeln, makarna, risotto, curry, köfte, kebap, kebab,
   pilav, steak, chicken, hähnchen, tavuk, salmon, lachs, somon, shrimp, prawn, garnelen, krabben, karides, schnitzel,
   braten, gulasch, eintopf, auflauf, gratin, marinade, penne, rigatoni, linguine, fettuccine, tagliatelle, gnocchi,
   ravioli, tortellini`,
);
/** A main dish, although it says "bread" in front of it: "Ekmek Arası Tavuk Döner". */
const MAIN_NAMES = list(
  `döner, köfte, kebap, kebab, tavuk, chicken, hähnchen, curry, pilav, steak, makarna, lasagne, lasagna, spaghetti, nudeln,
   risotto, schnitzel, gulasch, braten, burger, lachs, salmon, somon, balık, gratin, auflauf, eintopf, rouladen, roulade,
   frikadellen, buletten, garnelen, shrimp, karides, penne, rigatoni, linguine, fettuccine, tagliatelle, gnocchi, ravioli,
   tortellini, falafel, chili con carne, pork, beef, fisch, fish, meatballs, dolma, sarma, =bowl`,
);
/** Food when it stands last: "Kakao Kremalı Pasta", "Kahve Sosu", "Eggnog Fudge". */
const FOOD_LAST = list(
  `pasta, sauce, soße, sosu, sos, glaze, glasur, jam, marmelade, reçel, reçeli, konfitüre, jelly, gelee, dip, creme, =cream,
   kreması, =eier, =eggs, =bowl, dressing, vinaigrette, chowder, =oats, =balls, kugeln, =bites, =bars, fudge, trifle,
   pralinen, krapfen, popcorn, rosinen, cherries`,
);

/** Nobody shakes these with ice: a splash of tequila on chicken makes no cocktail. */
const SOLID = list(
  `=butter, tereyağı, mehl, flour, =un, backpulver, baking powder, kabartma, hefe, yeast, =öl, olivenöl, oil, yağ, yağı,
   zwiebel, zwiebeln, onion, onions, soğan, knoblauch, garlic, sarımsak, chicken, hähnchen, tavuk, beef, rind, kıyma,
   shrimp, garnelen, scampi, karides, salmon, lachs, somon, bacon, speck, pork, schwein, sausage, nudeln, pasta, makarna, spaghetti, bread, brot, ekmek, =reis, =rice, pirinç, potato, potatoes, kartoffeln, patates,
   gelierzucker, gelatine, gelatin, jelatin, löffelbiskuits, biskuit, wafers, raisins, rosinen, oats, haferflocken, yulaf`,
);
/** The way of cooking in the name of a dish: "Mulled Wine Poached Pears". */
const COOKED = list('poached, pochiert, pochierte, baked, roasted, glazed, stuffed, fried, grilled, braised, gebraten, gefüllte');

/** The site's own label for a dish, and for a bite between meals. */
const MAIN_DISH = /haupt(?:gericht|speise)|main (?:course|dish)|ana yemek/;
const SNACK = /snack|vorspeise|appeti[sz]er|starter|atistirmalik/;

/**
 * In German and English the dish stands in front: "Milchshake mit Keks", "Pancakes with coffee cream".
 * So it does before one word more: "Linsensuppe & Brot". "Cookies & Cream Milkshake" is a milkshake.
 */
const AND_WITH =
  /\s(?:mit|with|aus|from|auf|on|in|im|vom|für|for|ohne|without|nach|wie|to)\s.*$|\s(?:&|\+|und|and|ve)\s\S+$/iu;

/** "Kabeljau mit Gurkensalat", "Eggs on bread": a second thing on the plate. "Teig für Muffins" names the thing itself. */
const BESIDE = /^\s(?:mit|with|auf|on)\s/i;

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
  const names = wordsOf(plainly(title));
  /** The dish itself, without what stands beside it or in brackets: "Avocado Smoothie (Dairy-Free)". */
  const head = wordsOf(plainly(title.replace(/\s*\([^)]*\)/g, '').replace(AND_WITH, '')));
  const label = plainly(site.category);
  const siteWords = wordsOf(label);
  const own = [...names, ...siteWords];
  const ingredients = lines.map(parseIngredient);

  /** The food named last among the words, and where. */
  const foodIn = (words: readonly string[]) => {
    let best: { at: number; category: Category } | null = null;
    for (const [category, terms] of FOOD_CATEGORY) {
      const at = lastMention(words, terms);
      if (at >= 0 && at > (best?.at ?? -1)) best = { at, category };
    }
    if (best && /baking|side/.test(best.category) && lastMention(words, MAIN_NAMES) > best.at) best = { ...best, category: 'main' };
    // "Olive Oil Bread Dip"
    if (best && /^dips?$/.test(words.at(-1) ?? '')) best = { at: words.length - 1, category: 'side' };
    return best;
  };
  // Whole names only, with a Turkish or plural ending: "şerbeti" is a drink, "şerbetli" a cake soaked in syrup.
  const drinkNameIn = (words: readonly string[]) =>
    Math.max(
      lastMention(words, POURED_NAMES.filter((one) => /^=|\s/.test(one))),
      lastIndex(words, (word) =>
        POURED_NAMES.some(
          (one) =>
            word.endsWith(one) ||
            (word.startsWith(one) && /^(?:s|es|n|en|[iu]|s[iu]|n[iu]n)$/.test(word.slice(one.length))),
        ),
      ),
    );
  const drinkIn = (words: readonly string[]) => Math.max(drinkNameIn(words), lastMention(words, DRINK_WORDS));
  const named = (terms: readonly string[]) => ingredients.some((i) => mentions(wordsOf(plainly(i.name)), terms));
  const poured = ingredients.some(
    (i, n) => !NOT_POURED.test(fold(lines[n]!)) && wordsOf(plainly(i.name)).some((word) => SPIRITS.includes(word)),
  );
  const weighed = ingredients.some((i) => i.unit === 'g' || i.unit === 'kg' || i.unit === 'lb');
  const isCooked = named(SOLID);
  const siteFood = foodIn(siteWords);
  const isMeal = siteFood !== null || MAIN_DISH.test(label);
  const mixed = poured && !weighed && ingredients.length <= 9 && !isCooked && !isMeal && !SNACK.test(label);

  /** In a dish the drink only gives the taste: "Eierlikör-Gugelhupf", "Manhattan Clam Chowder". */
  const isDish = isCooked || (isMeal && siteFood?.category !== 'breakfast') || mentions(head, COOKED);
  const isTaste = (words: readonly string[]) => isDish && drinkIn(words) < words.length - 1;
  /** Of two things in a name the last one is the dish: a "Latte Macchiato Torte" is a cake, a "Brownie Milkshake" a drink. */
  const byName = (words: readonly string[]): Kind | null => {
    if (mentions(words, FOOD_NAMES)) return 'food';
    const food = Math.max(foodIn(words)?.at ?? -1, lastMention(words, FOOD_LAST));
    const drink = drinkNameIn(words);
    return food > drink || (drink >= 0 && isTaste(words)) ? 'food' : drink >= 0 ? 'drink' : null;
  };
  /** The place of a drink in the site's own label, unless a food stands behind it: "Kaffee & Kuchen". */
  const siteDrink = drinkIn(siteWords) > (isCooked ? Infinity : (siteFood?.at ?? -1)) || (drinkIn(siteWords) >= 0 && !siteFood);
  /** "Sloe gin", "Cranberry vodka": fruit that steeps in it. "Penne alla vodka" is cooked. */
  const isInfused = head.length >= 2 && SPIRITS.includes(head.at(-1)!) && !isDish && !mentions(head, FOOD_NAMES);
  const isDrink =
    mixed ||
    isInfused ||
    siteDrink ||
    (drinkIn(head) >= 0 && !isTaste(head)) ||
    // "Birnen in Glühwein" is a dessert, "Muntermacher mit Kaffee" is not.
    (drinkIn(names) >= 0 && !isDish && !weighed);
  const kind: Kind =
    byName(head) ??
    (byName(names) === 'food' && !isInfused ? 'food' : null) ??
    (isDrink ? 'drink' : null) ??
    (!foodIn(own) && !isDish && mentions(wordsOf(plainly(site.keywords)), DRINK_WORDS) ? 'drink' : 'food');

  const words = [...own, ...wordsOf(plainly(site.keywords))];
  if (kind === 'food') {
    const inName = foodIn(head)?.category ?? (mentions(head, MAIN_NAMES) ? 'main' : undefined);
    // What stands beside a dish says nothing about it, unless it is sweet.
    const beside = foodIn(names)?.category;
    const isBeside = BESIDE.test(AND_WITH.exec(title)?.[0] ?? '') && beside !== undefined && !/dessert|breakfast/.test(beside);
    const found =
      inName ??
      (isBeside ? undefined : beside) ??
      siteFood?.category ??
      (MAIN_DISH.test(label) || isBeside ? 'main' : undefined) ??
      foodIn(wordsOf(plainly(site.keywords)))?.category;
    return { kind, category: found ?? 'main', alcoholic: null };
  }
  const drinkOf = (from: readonly string[]) => DRINK_CATEGORY.find(([, terms]) => mentions(from, terms))?.[0];
  const category = drinkOf(own) ?? (mixed ? 'cocktail' : undefined) ?? drinkOf(words) ?? 'cold';
  const strong = (text: string) =>
    plainly(text)
      .split(OR)
      .some(
        (part) =>
          !SOBER_LINE.test(part) &&
          (ALCOHOL_PAIR.test(part) ||
            wordsOf(part).some((word) => ALCOHOL.has(word) || ALCOHOL_COMPOUND.test(word))),
      );
  const name = fold(title);
  const isSober = CALLED_SOBER.test(name) || SOBER_NAME.test(name) || SOBER_SHELF.test(textOf([site.category]).trim());
  // Keywords name whatever people search for: "mocktail" among them may stand below a real one.
  const isEither = CALLED_SOBER.test(textOf([site.category, site.keywords]));
  const isStrong = lines.some(strong) || (!isSober && ((category === 'cocktail' && !isEither) || strong(title)));
  return { kind, category, alcoholic: isStrong || (isSober ? false : null) };
}
