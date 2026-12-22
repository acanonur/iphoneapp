/**
 * Importing a recipe from a web page.
 *
 * Three sources, best first:
 *
 *  1. schema.org JSON-LD, which sites embed for search engines. Of 188 pages
 *     measured in December 2026, 60 % had it (Turkish ones 37 %).
 *  2. The same data written into the page's own tags (page/markup.ts).
 *  3. The page's words, read by their headings (page/text.ts): for pages
 *     without recipe data, and where that data is incomplete.
 *
 * The data is written by many different plugins and is messy in predictable
 * ways: the recipe hides in an "@graph", instructions come in four shapes,
 * text carries HTML and entities. Each function below absorbs one of those.
 * No network code here: the caller fetches the page.
 */

import { classifyRecipe, wordsOf } from './classifyRecipe';
import { decodeEntities, parseHtml, type El } from './page/html';
import { markupRecipes } from './page/markup';
import {
  COUNT,
  countOf,
  isForAPart,
  isNotesHeading,
  minutesFromWords,
  NOT_TEN,
  ONLY_THE_PART,
  pageTitle,
  textRecipes,
  type PageRecipe,
} from './page/text';
import { calmName, dishName, isTurkish, type RecipeDraft } from './recipeDraft';
import { parseIngredient } from './parseIngredient';
import { inSteps, minutesAt } from './steps';
import { fold } from './search';

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const DURATION =
  /^P(?:0+Y)?(?:0+M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i;

/** A schema.org time ("PT1H30M") in whole minutes; 0 when missing or unreadable. */
export function parseDuration(iso: unknown): number {
  if (typeof iso !== 'string') return 0;
  const text = iso.trim();
  const m = DURATION.exec(text);
  // "P" and "PT" alone match the pattern but say nothing.
  if (!m || !/\d/.test(text) || /T$/i.test(text)) return 0;

  const num = (part: string | undefined) => (part ? Number(part.replace(',', '.')) : 0);
  const seconds = num(m[1]) * 7 * 86400 + num(m[2]) * 86400 + num(m[3]) * 3600 + num(m[4]) * 60 + num(m[5]);
  if (seconds <= 0) return 0;
  // Under a minute still takes a minute; otherwise to the nearest minute.
  return seconds < 60 ? 1 : Math.round(seconds / 60);
}

function firstPositiveInteger(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 1 ? Math.floor(value) : null;
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\d+/g)) {
      const n = Number(match[0]);
      if (n > 0) return n;
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const n = firstPositiveInteger(item);
      if (n !== null) return n;
    }
    return null;
  }
  // A QuantitativeValue: { "@type": "QuantitativeValue", "value": 4 }.
  if (isObject(value)) return firstPositiveInteger(value.value);
  return null;
}

/** "1 Kuchen (12 Stücke)", "4-6 servings", "vier Portionen": a number of helpings, not of cakes. */
const helpings = (count: string) =>
  new RegExp(
    `(?<![a-z\\d])${NOT_TEN}${count}(?:\\s*(?:-|–|bis|to|oder|or|ila|veya)\\s*\\d+)?\\s*(?:portion|person|people|serving|slice|stuck|piece|kisi|porsiyon|dilim|muffin|cookie|kekse|platzchen|glas|glaser|glasses)`,
  );
const HELPINGS = helpings(COUNT);
const HELPINGS_IN_DIGITS = helpings('(\\d{1,3})');
/** "(one serving = 2 cookies)", "(one slice per person)", "(1 Portion = 250 ml)" */
const SAYS_HOW_BIG =
  /\((?:one|1|a|per|eine?|pro|je|bir|her)\s*(?:serving|portion|porsiyon|slice|piece|stuck|dilim|person|kisi)[^)]*\)/g;
const DOZENS = new RegExp(
  `(?<![a-z\\d/.,–-])(?:${COUNT}(?:\\s*(?:-|–|to|bis|or|oder)\\s*\\d+)?|a|ein)\\s*(?:dozen|dutzend|duzine)`,
);

/** "2 dozen", "One dozen", "half a dozen" in pieces; 0 for anything else. */
function dozens(text: string): number {
  if (/\bhalf a dozen|\bhalbes dutzend|\byarim duzine/.test(text)) return 6;
  const said = DOZENS.exec(text);
  return said ? 12 * (said[1] ? countOf(said[1]) : 1) : 0;
}

/** "1 Blech", "2 loaves": how many people that feeds, nobody says. 24 mince pies are 24 pieces, like four pancakes. */
const WHOLE_THING =
  /^\D{0,20}[1-4]\s+(?:\S+\s+){0,3}?(?!pfannkuchen|eierkuchen|reibekuchen|kartoffelkuchen|pancakes?|cupcakes?|hotcakes?|cakepops?)\S*(?:kuchen|torten?|brote?|laibe?|blech(?:e|en)?|form(?:en)?|gugelhupf|zopf|zopfe|stollen|cakes?|loaf|loaves|pies?|tarts?|trays?|tins?|pans?|batch(?:es)?|tepsi|tepsilik|kalip|kaliplik|somun|kek|pasta|ekmek)\b/;
/** The size of the tin, a weight or a volume: "9-inch", "26er Springform", "9x13", "750 g", "2 pints". */
const SIZE =
  /\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:cm|inch(?:es)?|zoll))?|(\d+(?:[.,]\d+)?)\s*-?\s*(?:(?:cm|inch(?:es)?|zoll|er(?=[ -]?(?:\S*form|blech))|kg|g|gr|gramm?|ml|cl|l|lit(?:er|re)s?|pints?|quarts?|gallons?|cups?|oz|ounces?|lbs?|pounds?)(?![a-z])|["”″])/g;

/**
 * How many servings a recipe yield means: "Serves 6" -> 6, "4-6 servings" -> 4;
 * null when it says nothing usable. One whole cake is not one serving.
 */
export function parseYield(value: unknown): number | null {
  const said = [value].flat().map((one) => (typeof one === 'string' ? fold(one).replace(SAYS_HOW_BIG, ' ') : one));
  const texts = said.filter((one) => typeof one === 'string');
  for (const text of texts) {
    // Where there is a digit, that is the number, and "one slice per person" is none.
    const count = dozens(text) || countOf((/\d/.test(text) ? HELPINGS_IN_DIGITS : HELPINGS).exec(text)?.[1]);
    if (count > 0) return count;
  }
  if (texts.some((text) => WHOLE_THING.test(text))) return null;
  // Plugins write the number once more on its own: ["500", "500 g"].
  const sizes = texts.flatMap((text) => [...text.matchAll(SIZE)].map((size) => size[1]));
  return firstPositiveInteger(
    said.map((one) => (typeof one !== 'string' ? one : sizes.includes(one.trim()) ? '' : one.replace(SIZE, ' '))),
  );
}

function flattenJsonLd(value: unknown, into: unknown[]): void {
  if (Array.isArray(value)) {
    for (const item of value) flattenJsonLd(item, into);
    return;
  }
  if (!isObject(value)) return;
  const graph = value['@graph'];
  if (graph !== undefined) {
    // The wrapper itself is only worth keeping if it is a thing of its own.
    if (value['@type'] !== undefined) into.push(value);
    flattenJsonLd(graph, into);
    return;
  }
  into.push(value);
}

function parseJsonBlock(source: string): unknown {
  const text = source
    .trim()
    // Old pages wrap scripts in HTML comments or CDATA sections.
    .replace(/^(?:\/\/\s*)?<!\[CDATA\[|(?:\/\/\s*)?\]\]>$/g, '')
    .replace(/^<!--|-->$/g, '')
    .trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    // A common fault: raw line breaks or tabs inside string values. Outside strings they are only whitespace.
    try {
      return JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '));
    } catch {
      return undefined;
    }
  }
}

const SCRIPT = /<script\b([^<>]*)>/gi;
/** Looked for on its own: one pattern for the whole element would search the rest of the page at every script. */
const SCRIPT_END = /<\/script\s*>/gi;
const TYPE_ATTRIBUTE = /(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;

/** Every JSON-LD object on a page, with arrays and "@graph" containers opened up; broken blocks are skipped. */
export function extractJsonLd(html: string): unknown[] {
  const nodes: unknown[] = [];
  SCRIPT.lastIndex = 0;
  for (let script = SCRIPT.exec(html); script; script = SCRIPT.exec(html)) {
    const start = SCRIPT.lastIndex;
    SCRIPT_END.lastIndex = start;
    const end = SCRIPT_END.exec(html);
    SCRIPT.lastIndex = end ? SCRIPT_END.lastIndex : html.length;
    const type = TYPE_ATTRIBUTE.exec(script[1]!);
    // Some shops write the plus sign as "&#x2B;".
    const value = decodeEntities(type?.[1] ?? type?.[2] ?? type?.[3] ?? '');
    if (value.trim().toLowerCase() !== 'application/ld+json') continue;
    const parsed = parseJsonBlock(html.slice(start, end?.index));
    if (parsed !== undefined) flattenJsonLd(parsed, nodes);
  }
  return nodes;
}

function isRecipeType(type: unknown): boolean {
  const one = (t: unknown) => typeof t === 'string' && /^(?:https?:\/\/schema\.org\/|schema:)?recipe$/i.test(t.trim());
  return Array.isArray(type) ? type.some(one) : one(type);
}

/** The recipes among a page's JSON-LD objects. */
export function findRecipeNodes(nodes: readonly unknown[]): Json[] {
  const recipes = (items: readonly unknown[]) =>
    items.filter((item): item is Json => isObject(item) && isRecipeType(item['@type']));
  const own = recipes(nodes);
  // Some sites describe the page and put the recipe inside it as its main entity.
  return own.length > 0 ? own : recipes(nodes.flatMap((node) => (isObject(node) ? [node.mainEntity].flat() : [])));
}

// Tags that separate words when they are removed; inline ones (<b>, <a>) do not.
const BLOCK_TAG = /<\/?(?:br|p|div|li|ul|ol|h[1-6]|tr|td)\b[^>]*>/gi;
const ANY_TAG = /<\/?[a-z][^>]*>/gi;

/** A letter that some sites encode twice ("s&amp;uuml;z"). "&amp;lt;" is meant as it stands. */
const ENCODED_TWICE =
  /&(?!(?:lt|gt|amp|quot|apos|#0*(?:34|38|39|60|62)|#x0*(?:22|26|27|3c|3e));)(?:[a-z][a-z0-9]*|#\d+|#x[0-9a-f]+);/gi;

/** Page text as plain text: no HTML tags, entities decoded, whitespace tidied. */
export function cleanText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const stripTags = (text: string) => text.replace(BLOCK_TAG, ' ').replace(ANY_TAG, '');
  // Tags again after decoding, for sites that escape their HTML ("&lt;p&gt;").
  return stripTags(decodeEntities(stripTags(String(value))).replace(ENCODED_TWICE, (letter) => decodeEntities(letter)))
    .replace(/[\u00ad\ufffc]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "1. Mix. 2. Bake." -> ["Mix.", "Bake."]; only when the markers count up from 1, so "Add 2. …" survives. */
function splitNumbered(text: string): string[] | null {
  const start = /^\s*1[.)]\s+/.exec(text);
  if (!start) return null;
  const steps: string[] = [];
  let rest = text.slice(start[0].length);
  for (let n = 2; ; n++) {
    const next = new RegExp(`\\s${n}[.)]\\s+`).exec(rest);
    if (!next) break;
    steps.push(rest.slice(0, next.index));
    rest = rest.slice(next.index + next[0].length);
  }
  if (steps.length === 0) return null;
  steps.push(rest);
  return steps;
}

function stepsFromString(text: string): string[] {
  const lines = text
    .replace(/<br\s*\/?>|<\/(?:p|li|div)>/gi, '\n')
    .split(/\r?\n|\r/)
    .map(cleanText)
    .filter(Boolean);
  if (lines.length === 1) {
    const numbered = splitNumbered(lines[0]!);
    if (numbered) return numbered.map(cleanText).filter(Boolean);
  }
  // The app numbers steps itself, so "1." / "2)" in front of a line goes.
  return lines.map((line) => line.replace(/^\d+[.)]\s+/, '')).filter(Boolean);
}

/** A closing greeting, not something to do. */
const FAREWELL =
  /^(?:afiyet (?:seker )?olsun|guten appetit|lasst es euch schmecken|enjoy(?: your meal)?|bon appetit)[\s.!:)❤️🙂]*$/iu;
/** The same at the end of the last step: "… auskühlen lassen. Guten Appetit! 😋" */
const AND_FAREWELL =
  /(?<=[\p{L}\d)][.!…])\s+(?:af[iİ]yet (?:[şŞ]eker )?olsun|guten appetit|lasst es euch schmecken|enjoy(?: your meal)?|bon app[eé]tit)(?:[\s.!:)…]|\p{Extended_Pictographic}|\uFE0F)*$/iu;

/** "… pişirin. Afiyet olsun! Bu tarifi annemden …": what is said after the wish is talk, or a tip. */
const AND_THEN_TALK =
  /^(.*?[\p{L}\d)][.!…]*)\s+((?:af[iİ]yet (?:[şŞ]eker )?olsun|guten appetit|bon app[eé]tit)(?!\p{L}).{25,})$/isu;

interface Instructions {
  steps: string[];
  tips: string[];
}

/** Lines under "NOTES" or "Püf Noktaları" are tips, unless numbered steps go on below them. */
function apart(lines: readonly string[]): Instructions {
  const at = lines.findIndex(isNotesHeading);
  if (at < 0 || lines.slice(at).some((line) => /^\d+[.)]\s/.test(line))) return { steps: [...lines], tips: [] };
  return { steps: lines.slice(0, at), tips: lines.slice(at + 1) };
}

/** One step. "Kartoffeln pellen\nSobald sie handwarm sind, …": a heading and its sentence must not run together. */
function stepFromText(value: unknown): string {
  if (typeof value !== 'string') return cleanText(value);
  const [heading, next, ...rest] = value
    .split(/\r?\n|\r|<br\s*\/?>|<\/(?:p|div|h[1-6])>/i)
    .map(cleanText)
    .filter(Boolean);
  return heading &&
    next &&
    heading.length <= 60 &&
    next.length > heading.length &&
    !/[.!?:;,…]$/.test(heading) &&
    /^\p{Lu}\p{L}/u.test(next)
    ? [`${heading}:`, next, ...rest].join(' ')
    : cleanText(value);
}

function readInstructions(value: unknown): Instructions {
  if (typeof value === 'string') return apart(stepsFromString(value));
  const into: Instructions = { steps: [], tips: [] };
  if (Array.isArray(value)) {
    for (const item of value) {
      const { steps, tips } = readInstructions(item);
      into.steps.push(...steps);
      into.tips.push(...tips);
    }
  } else if (isObject(value)) {
    let read = into;
    // A HowToSection: its name is a heading, not a step.
    if (value.itemListElement !== undefined) read = readInstructions(value.itemListElement);
    // A section with its steps written as one block of HTML.
    else if (typeof value.text === 'string' && /<li\b/i.test(value.text)) read = apart(stepsFromString(value.text));
    else read.steps.push(...[stepFromText(value.text) || cleanText(value.name)].filter(Boolean));
    if ([value['@type']].flat().includes('HowToTip') || isNotesHeading(cleanText(value.name)))
      return { steps: [], tips: [...read.steps, ...read.tips] };
    return read;
  }
  return into;
}

/** A recipe's instructions in any of the shapes sites publish them, as a flat list of steps. */
export function parseInstructions(value: unknown): string[] {
  return readInstructions(value).steps;
}

/** "…" cut at a word boundary, the whole thing at most `max` characters. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  let head = text.slice(0, max - 1);
  const next = text[max - 1];
  if (next !== undefined && !/\s/.test(next)) {
    const space = head.lastIndexOf(' ');
    if (space > 0) head = head.slice(0, space);
  }
  return `${head.replace(/[\s,;:.–—-]+$/, '')}…`;
}

/** One entry of an ingredient list, whatever a plugin made of it: text, or an object with the text inside. */
function ingredientText(value: unknown): string {
  // Several plugins put brackets around a note that has them already, "1 onion ((diced))", or that begins with a comma.
  if (!isObject(value))
    return cleanText(value)
      .replace(/\(\(([^()]*)\)\)/g, '($1)')
      .replace(/\s*\(\s*,\s*([^()]+)\)/g, ', $1');
  // A schema.org PropertyValue or QuantitativeValue says { "value": 200, "unitText": "g" }.
  const plain = (part: unknown): string =>
    isObject(part) ? [part.value, part.unitText].map(cleanText).filter(Boolean).join(' ') : cleanText(part);
  const amount = [value.amount, value.quantity, value.value, value.unit, value.unitText]
    .map(plain)
    .filter(Boolean)
    .join(' ');
  const name = [value.name, value.text, value.ingredient, value.item, value.title].map(cleanText).find(Boolean) ?? '';
  return [amount, name].filter(Boolean).join(' ');
}

function ingredientLines(node: Json): string[] {
  // "ingredients" is the property's old schema.org name, still used by some sites.
  const raw = node.recipeIngredient ?? node.ingredients;
  if (typeof raw === 'string')
    return raw
      .replace(/<br\s*\/?>|<\/(?:p|li|div)>/gi, '\n')
      .split(/[\r\n]+/)
      .map(cleanText)
      .filter(Boolean);
  // One ingredient alone, or a list some plugin wrote as {"0": …, "1": …}.
  if (isObject(raw)) return (raw['0'] === undefined ? [raw] : Object.values(raw)).map(ingredientText).filter(Boolean);
  return Array.isArray(raw) ? raw.flat().map(ingredientText).filter(Boolean) : [];
}

/** "Für den Teig:", "Üzeri için", "Zutaten" among the ingredients: the name of a part, not something to buy. */
const isPartName = (line: string) =>
  line.length <= 60 &&
  !/\d|:\s*\S/.test(line) &&
  (/:$/.test(line) ||
    /^(?:zutaten|ingredients|malzemeler)\b/i.test(line) ||
    ONLY_THE_PART.test(line) ||
    isForAPart(line));
/** "Für 8-12 Stück", "Zutaten für 12 Stück", "Für ca. 20 Plätzchen:" as the first item of the list. */
const isYieldLine = (line: string) =>
  /^(?:(?:zutaten|ingredients)\s+)?(?:für|for|ergibt|makes|serves)\s+(?:ca\.?\s*|etwa\s+|about\s+)?\d+(?:\s*[-–]\s*\d+)?(?:\s+\p{L}+)?\s*[.:]?$/iu.test(
    line,
  );

/** Hands-on and waiting time from whichever of the three times a page gives. */
function times(prep: number, cook: number, total: number): { prepMinutes: number; cookMinutes: number } {
  if (prep === 0 && cook === 0) return { prepMinutes: 0, cookMinutes: total };
  // Only one and a total given: the rest of the total is the other.
  if (cook === 0 && total > prep) return { prepMinutes: prep, cookMinutes: total - prep };
  if (prep === 0 && total > cook) return { prepMinutes: total - cook, cookMinutes: cook };
  return { prepMinutes: prep, cookMinutes: cook };
}

interface Parts {
  title: string;
  summary: string;
  servings: number | null;
  prep: number;
  cook: number;
  total: number;
  lines: string[];
  steps: string[];
  notes: string[];
  category: unknown;
  keywords: unknown;
}

/** "PT1H30M", but also "1 1/2 hours", a bare "90", and "PT1H30" without its last letter. */
const minutes = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') return 0;
  const said = String(value).trim();
  if (/^\d{1,3}$/.test(said)) return Number(said);
  const words = said.replace(/^P\S*T/i, '');
  return parseDuration(said) || minutesFromWords(words) || (minutesAt(words) ?? 0);
};

/** "Gnocchi-Auflauf von kochfee77": who wrote it is not part of the name. */
function withoutAuthor(title: string, author: unknown): string {
  for (const one of [author].flat()) {
    const name = cleanText(isObject(one) ? one.name : one);
    const short = title.slice(0, title.length - name.length).replace(/\s+(?:von|by|from|[-–—|])\s*$/i, '');
    if (name && title.endsWith(name) && short.length >= 3 && short.length < title.length - name.length) return short;
  }
  return title;
}

function fromNode(node: Json): Parts {
  const { steps, tips } = readInstructions(node.recipeInstructions ?? node.instructions);
  return {
    title: withoutAuthor(cleanText(node.name), node.author),
    summary: cleanText(node.description),
    servings: parseYield(node.recipeYield ?? node.yield),
    prep: minutes(node.prepTime),
    cook: minutes(node.cookTime),
    total: minutes(node.totalTime),
    lines: ingredientLines(node).filter((line) => !isPartName(line) && !isYieldLine(line)),
    steps: steps.filter(
      (step, i) =>
        step !== steps[i - 1] &&
        !FAREWELL.test(fold(step)) &&
        !/^(?:zubereitung|directions|instructions|method|yapılışı|hazırlanışı)\s*:?$/i.test(step),
    ),
    notes: tips,
    category: node.recipeCategory,
    keywords: node.keywords,
  };
}

function fromText(recipe: PageRecipe): Parts {
  let steps = recipe.steps.filter((step) => !FAREWELL.test(fold(step)));
  const talk: string[] = [];
  const last = steps.findIndex((step) => AND_THEN_TALK.test(step) || AND_FAREWELL.test(step));
  if (last >= 0) {
    const [, done, rest] = AND_THEN_TALK.exec(steps[last]!) ?? [];
    // A tag or the words under a picture say nothing: "Vişne şurubu".
    const later = steps.slice(last + 1).filter((step) => step.length > 40 || /[.!?)]$/.test(step));
    // Wished halfway, with more to do below than above, it ends nothing.
    const goesOn = later.length > last + 1;
    const after = [rest ?? '', ...(goesOn ? [] : later)].filter(Boolean).join('\n');
    if (after) talk.push(shorten(after, 900));
    steps = [...steps.slice(0, last), done ?? steps[last]!.replace(AND_FAREWELL, ''), ...(goesOn ? later : [])];
  }
  return {
    title: recipe.title,
    summary: '',
    servings: recipe.servings,
    prep: recipe.prepMinutes,
    cook: recipe.cookMinutes,
    total: recipe.totalMinutes,
    lines: recipe.ingredients,
    steps,
    notes: [...recipe.notes, ...talk],
    category: undefined,
    keywords: undefined,
  };
}

/** Several ingredients run together in one line, as broken plugins publish them. */
const isGlued = (line: string) =>
  line.length > 90 &&
  (line.match(/\d+\s*(?:g|gr|gram|ml|kg|l|cl|EL|TL|oz|cups?|bardak|su bardağı|yemek kaşığı|tane|adet|diş)\b/g) ?? [])
    .length >= 3;
/** Style sheets and tags that leaked into the text. */
const isCode = (text: string) => /style=|font-(?:size|family):|<\/?[a-z]+[ >]|\{[^}]*:[^}]*\}/i.test(text);

/** The rest of a tag cut in two: 'step-2″ style=“border: 0px“>2. Für die Streusel …'. */
const BROKEN_TAG = /^[^<>]{0,80}\bstyle=[^<>]*>\s*(?:\d+[.)]\s+)?/i;

/** How many of the lines say how much. */
const amountsIn = (lines: readonly string[]) => lines.filter((line) => parseIngredient(line).qty !== null).length;
/** Nothing but names: "Markenbutter", "Weizenmehl Type 550", "Schweinehack". */
const isOnlyNames = (lines: readonly string[]) => lines.length >= 3 && amountsIn(lines) * 5 < lines.length;

/** What the page's recipe data lacks, or writes in a way nobody could cook from. */
function gaps(parts: Parts): { ingredients: boolean; steps: boolean } {
  const all = parts.steps.join(' ');
  return {
    // Names without amounts: the numbers are on the page, not in the data.
    ingredients: parts.lines.length < 2 || parts.lines.some(isGlued) || isOnlyNames(parts.lines),
    steps: parts.steps.length === 0 || parts.steps.some(isCode) || (parts.steps.length === 1 && all.length > 450),
  };
}

/** How many of the words in the known lines a candidate from the page's text shares, from 0 to 1. */
function likeness(parts: Parts, recipe: PageRecipe): number {
  const known = new Set(wordsOf(parts.title, parts.lines).filter((w) => w.length > 3));
  const words = new Set(wordsOf(recipe.title, recipe.ingredients).filter((w) => w.length > 3));
  return known.size === 0 ? 0 : [...known].filter((w) => words.has(w)).length / known.size;
}

function toDraft(parts: Parts): RecipeDraft {
  const title = calmName(dishName(parts.title), isTurkish(parts.title + parts.lines.join(' ')));
  return {
    title,
    summary: shorten(parts.summary, 300),
    ...classifyRecipe(title, parts.lines, { category: parts.category, keywords: parts.keywords }),
    servings: parts.servings,
    ...times(parts.prep, parts.cook, parts.total),
    ingredients: parts.lines,
    steps: inSteps(parts.steps.map((step) => step.replace(BROKEN_TAG, ''))),
    notes: parts.notes.join('\n'),
  };
}

/** Which sources to use; all of them, except when measuring what each is worth. */
export interface Sources {
  markup?: boolean;
  text?: boolean;
}

/** A category page can carry recipe data without a recipe in it. That is no recipe, and not an empty form either. */
const isUsable = (draft: RecipeDraft): boolean => draft.ingredients.length >= 2 || draft.steps.length > 0;

/**
 * The recipes in a page's data: the one the page is about, and others that
 * stand there in full. Teasers for further recipes are only a name and a
 * picture, and some pages describe the same recipe twice.
 */
function fromNodes(nodes: readonly Json[]): Parts[] {
  const all = nodes.map(fromNode);
  const whole = all.filter((one) => one.lines.length >= 2 && one.steps.length > 0);
  const different = whole.filter(
    (one, i) => !whole.slice(0, i).some((other) => other.title === one.title || `${other.lines}` === `${one.lines}`),
  );
  return different.length > 0 ? different : all.slice(0, 1);
}

/**
 * "For the toffee sauce" and what goes into it, when the page lists it and its recipe data has forgotten it. Only a part
 * with a name and amounts of its own, and not the same list again in other units.
 */
function forgotten(lines: readonly string[], page: PageRecipe): string[] {
  const keyOf = (line: string) => fold(line).replace(/[^\p{L}\d]+/gu, '');
  const nameOf = (line: string) => fold(parseIngredient(line).name);
  const onPage = new Set(page.ingredients.map(keyOf));
  if (lines.length < 3 || lines.filter((line) => onPage.has(keyOf(line))).length < lines.length * 0.9) return [];
  const known = new Set(lines.map(keyOf));
  const names = new Set(lines.map(nameOf));
  return page.groups.flatMap(({ at }, i) => {
    const part = page.ingredients.slice(at, page.groups[i + 1]?.at);
    const isNew =
      amountsIn(part) >= 2 &&
      amountsIn(part) * 2 > part.length &&
      !part.some((line) => known.has(keyOf(line))) &&
      part.filter((line) => names.has(nameOf(line))).length * 2 <= part.length;
    return isNew ? part : [];
  });
}

/** Every recipe on a page, best first. Empty when the page holds none. */
export function importAllFromHtml(html: string, sources: Sources = {}): RecipeDraft[] {
  let page: El | null = null;
  const tree = () => (page ??= parseHtml(html));
  const drafts = (all: readonly Parts[]) => all.map(toDraft).filter(isUsable);

  let found = fromNodes(findRecipeNodes(extractJsonLd(html)));
  if (found.length === 0 && sources.markup !== false) found = fromNodes(markupRecipes(tree()));
  const [parts, ...others] = found;
  const missing = parts ? gaps(parts) : { ingredients: true, steps: true };
  if (parts && !parts.title) parts.title = pageTitle(tree());
  const isTimed = parts && parts.prep + parts.cook + parts.total > 0;
  if (sources.text === false) return drafts(found);

  let read: PageRecipe[] = [];
  try {
    read = textRecipes(tree());
  } catch (error) {
    // Whatever is wrong with the page's text, the recipe data is still good.
    if (!parts) throw error;
  }
  if (!parts) return drafts(read.map(fromText));

  // Where the recipe data is incomplete, the page's own words fill the gaps.
  const match = [...read].sort((a, b) => likeness(parts, b) - likeness(parts, a))[0];
  if (match) {
    const same = likeness(parts, match) >= 0.5;
    const { ingredients } = match;
    const says =
      ingredients.length === parts.lines.length &&
      isOnlyNames(parts.lines) &&
      amountsIn(ingredients) > amountsIn(parts.lines);
    if (missing.ingredients && (ingredients.length > parts.lines.length || says)) parts.lines = ingredients;
    if (!missing.ingredients && same) parts.lines = [...parts.lines, ...forgotten(parts.lines, match)];
    if (missing.steps && match.steps.length > parts.steps.length) parts.steps = fromText(match).steps;
    if ((missing.ingredients || missing.steps) && parts.notes.length === 0) parts.notes = match.notes;
    if (missing.ingredients || same) parts.servings ??= match.servings;
    if (!isTimed && same)
      Object.assign(parts, { prep: match.prepMinutes, cook: match.cookMinutes, total: match.totalMinutes });
  }
  return drafts([parts, ...others]);
}

/** The recipe on a web page, or null when there is none to be found. */
export function importFromHtml(html: string, sources?: Sources): RecipeDraft | null {
  return importAllFromHtml(html, sources)[0] ?? null;
}
