/**
 * A recipe on its way into the editor, wherever it was read: a web page, a
 * caption, a text someone pasted.
 *
 * It holds plain strings in one language, and the ingredients as the source
 * wrote them. The cook sees those very lines in the form; they are taken apart
 * into amounts and units only when the recipe is saved.
 */

import type { Category, Kind } from '../model/types';
import { dishFromTitle } from './caption/title';
import { classifyRecipe } from './classifyRecipe';
import { extractRecipe } from './extractRecipe';
import { fold } from './search';
import { inSteps } from './steps';

export interface RecipeDraft {
  title: string;
  summary: string;
  kind: Kind;
  category: Category;
  /** Null when the source does not say, which is no reason to call it alcohol-free. */
  alcoholic: boolean | null;
  /** Null when the source does not say, so that the form can ask. */
  servings: number | null;
  prepMinutes: number;
  cookMinutes: number;
  /** One line per ingredient, as written. */
  ingredients: string[];
  steps: string[];
  notes: string;
}

/** With what a cook needs: something to put in, and what to do with it. */
export const isWhole = (draft: RecipeDraft): boolean => draft.ingredients.length >= 2 && draft.steps.length > 0;

const RECIPE_WORD = /\b(?:(?:grund|original)?rezepte?|recipes?|tarifi|tarif|tarifleri)\b/i;
/** "… Tarifi", "… Rezept (mit Video)", "… Recipe & Video" at the end of a name. */
const ENDS_IN_RECIPE =
  /(?:\s+(?:tar[iİ]f[iİ]?|(?:grund|original)?rezept|recipe)(?:\s*\([^)]*\)|\s*(?:&|\+|and|und|ve)\s+videos?u?)?)+[\s,;:]*$/i;
/** "Rezept: …", "[Rezept] …", "Recipe – …", "Tarif: …" in front of a name. */
const BEGINS_WITH_RECIPE =
  /^(?:\[(?:rezept|recipe|tar[iİ]f)\]\s*[:–|-]?\s*|(?:rezept|recipe|tar[iİ]f)\s*(?::|\||\s[–-])\s*)(?=\S{2})/i;
/** "(Makes 12)", "(serves 4-6)", "(für 4 Personen)", "(4 kişilik)": how much it makes is no part of its name. */
const YIELD_IN_BRACKETS =
  /\s*\((?:(?:makes|serves|für|for|ergibt|yields?)\s+(?:about\s+|ca\.?\s+)?\d+[^()]{0,20}|\d+(?:\s*[-–]\s*\d+)?\s*(?:kişilik|porsiyon|adet|portionen|personen|stück|servings|pieces))\)/i;
/** What is left of "Omas Rezept: …", "Günün Tarifi: …", "Healthy Recipe: …" or "Ayşe’nin Tarifi: …" names no dish. In folded text. */
const NO_DISH = new RegExp(
  `^(?:(?:${[
    'omas?|mamas?|mein|unser|das|(?:aller)?best(?:es?)?|einfaches?|schnelles?|gesundes|leckeres|neues|original|ddr',
    'vegan(?:es)?|vegetari(?:an|sches)|gluten(?:-| )?fr(?:ee|eies)|low[- ]carb|keto|thermomix|air ?fryer|weihnacht(?:en|s|liches)?',
    'my|our|the|easy|quick|simple|healthy|secret|favou?rite|family|kids?|restaurant|instant pot|slow cooker|one[- ]pot',
    'breakfast|lunch|dinner|dessert|snack|(?:mid)?week(?:end|night)?|summer|winter|christmas|thanksgiving|easter|holiday',
    'annemin|anne|(?:anne|baba)anne(?:min)?|benim|sefin|gunun|haftanin|ayin|ramazan|iftar|sahur|bayram|kahvalti|diyet',
    'pratik|kolay|nefis|enfes|efsane|orijinal|yeni|kusursuz|kisa|harika|muhtesem|sahane|lezzetli|ozel|(?:\\d+|iki|uc|dort|bes) malzemeli(?:k)?|malzemeli',
  ].join('|')})(?: |$))+$|'(?:n?[iu]n|s)$`,
);
/** "Kabaklı 15 Kolay Tarif", "2 pratik tarif": a page of many recipes, or only praise. In folded text. */
const ONLY_PRAISE =
  /(?:^| )(?:\d+|(?:bir|bu|her|tek|cok|en|pratik|kolay|nefis|enfes|leziz|lezzetli|degisik|farkli|videolu|denenmis|guzel|harika|ozel|yeni|saglikli|basit|begenilen|unutturan))$/;
/** "Sütlaç nasıl yapılır? İşte malzemeleri": a title that asks, and names the dish in front of the question. */
const ASKED = /^(?!evde\s+nas|peki\s+nas)(.{3,}?)\s+nas[ıIi]l\s+(?:yap[ıIi]l|haz[ıIi]rlan|pi[şŞ])/i;
/** "How to Make a Proper Mojito". */
const HOW_TO = /^how to (?:make|cook|bake|prepare)\s+(?:(?:an?|the|your)\s+)?(?=\S{3})/i;

/** "Kafeleri kıskandıran lezzet: Ev yapımı soğuk kahve" and then "nasıl yapılır?": the question is about the last part. */
function askedFor(text: string): string {
  const tail = text.split(/(?:[:!?…]|\.{3})\s+/).at(-1)!;
  // "Revani tarifi: Şerbeti tam kıvamında revani": there the first part names it already.
  return /^\p{Lu}\S* \S/u.test(tail) && !RECIPE_WORD.test(text) ? tail : text;
}

/** "Kısır Tarifi - Adım Adım Videolu Anlatım!" -> "Kısır": the dish, without what a site adds for search engines. */
export function dishName(title: string): string {
  // That is no name any more.
  if (title.length > 300) return title;
  const bare = title.replace(BEGINS_WITH_RECIPE, '').replace(YIELD_IN_BRACKETS, '').trim();
  if (bare !== title && bare.length >= 3) return dishName(bare);
  const asked = ASKED.exec(title);
  if (asked) return dishName(askedFor(asked[1]!));
  if (HOW_TO.test(title)) {
    const dish = title.replace(HOW_TO, '');
    return dishName(dish[0]!.toUpperCase() + dish.slice(1));
  }
  const parts = title.split(/\s*\|+\s*|\s+[–—»·-]\s+|(?:[:!…]|\.{3})\s+/);
  let name = parts[0]!;
  // "Tatlıların kralı: Usta şeflerin Revani tarifi": the dish is in the half that ends in "tarifi".
  const tail = parts.at(-1)!;
  if (parts.length === 2 && !RECIPE_WORD.test(name) && /^\S+ .*\S \S*(?:tarifi|nasıl yapılır)\??$/iu.test(tail)) {
    return dishName(tail);
  }
  // "Lasagne Rezept - wie beim Italiener": the name ends where the word for recipe does.
  for (const part of ENDS_IN_RECIPE.test(name) ? [] : parts.slice(1)) {
    if (RECIPE_WORD.test(part) || /adım adım|videolu|schritt für schritt|step by step|nasıl yapılır/i.test(part)) break;
    name = title.slice(0, title.indexOf(part, name.length) + part.length);
  }
  const short = name
    .replace(ENDS_IN_RECIPE, '')
    .replace(/[\s,;:]+$/, '')
    .trim();
  const isPraise = /tar[iİ]f[\s,;:]*$/i.test(name) && ONLY_PRAISE.test(fold(short));
  return short.length >= 3 && !NO_DISH.test(fold(short)) && !isPraise ? short : title;
}

/** Words that stay small inside a name. */
const JOINING = new Set(
  've ile und oder mit aus vom von nach im in auf für ohne and or with of the a an on for from'.split(' '),
);

/**
 * "MERCİMEK ÇORBASI" -> "Mercimek Çorbası": posts shout, a recipe book does
 * not. Of any other name only the first letter changes, if it is a small one.
 */
export function calmName(name: string, turkish: boolean): string {
  const letters = name.replace(/[^\p{L}]/gu, '');
  const small = (text: string) => (turkish ? text.replace(/I/g, 'ı') : text).replace(/İ/g, 'i').toLowerCase();
  const capital = (letter: string) => (turkish && letter === 'i' ? 'İ' : letter.toUpperCase());
  if (letters.length < 4 || letters !== letters.toUpperCase()) return name.replace(/^\p{Ll}/u, capital);
  return name.replace(/\p{L}+(?:['’]\p{L}+)*/gu, (word, at: number) => {
    // "BBQ", "XXL": a word without a vowel is an abbreviation.
    if (!/[AEIİOUÖÜÄY]/.test(word)) return word;
    const lower = small(word);
    return at > 0 && JOINING.has(lower) ? lower : capital(lower[0]!) + lower.slice(1);
  });
}

/** Letters that only Turkish has, of the three languages the app speaks. */
export const isTurkish = (text: string): boolean => /[ıİşŞğĞ]/.test(text);

/** What a post is called, without hashtags and pictures: for a recipe whose text never names the dish. */
export function postName(title: string): string {
  const plain = title
    .replace(/#[\p{L}\p{N}_]+/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s|/–—:·•-]+|[\s|/–—:·•-]+$/g, '');
  return calmName(plain, isTurkish(plain));
}

/**
 * The recipe in a plain text, or null when the text holds none.
 *
 * `postTitle` is what the video or post is called, for texts that never name
 * the dish themselves.
 */
export function draftFromText(text: string, postTitle = ''): RecipeDraft | null {
  const read = extractRecipe(text);
  if (!read) return null;
  const title = calmName(read.title ?? dishFromTitle(postTitle) ?? '', isTurkish(text)) || postName(postTitle);
  return {
    title,
    summary: '',
    ...classifyRecipe(title, read.ingredients),
    servings: read.servings,
    prepMinutes: read.prepMinutes,
    cookMinutes: (read.minutes ?? 0) - read.prepMinutes,
    ingredients: read.ingredients,
    steps: inSteps(read.steps),
    notes: '',
  };
}
