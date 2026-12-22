/**
 * Reading an ingredient line as a cook writes it — "1½ tbsp olive oil",
 * "2 EL Olivenöl", "1 yemek kaşığı domates salçası" — into quantity, unit,
 * name and note.
 *
 * Used for lines typed into the editor and for every ingredient of an
 * imported recipe, so it has to cope with English, Turkish and German, and
 * with the way people write under a video: "yarım kilo kıyma", "Mehl 500g",
 * "a pinch of salt", "1-1/2 cups".
 *
 * One rule runs through it: **when in doubt, leave the words alone.** A line
 * that is not understood keeps its text as the name and reads exactly as it
 * was written; a line that is misunderstood puts a wrong amount in someone's
 * bowl.
 */

import type { Unit } from '../model/types';
import { baseFactor, isMeasure, unitFamily } from './quantity';

export interface ParsedIngredient {
  qty: number | null;
  /** The upper end of a range: 3 in "2-3 tomatoes". */
  upTo?: number;
  unit: Unit | null;
  name: string;
  note?: string;
}

/** Unit words in English, Turkish and German, lower-case, mapped to a Unit. Exported for tests. */
export const UNIT_ALIASES: Readonly<Record<string, Unit>> = {
  // weight
  g: 'g', gr: 'g', gm: 'g', gram: 'g', grams: 'g', gramm: 'g', gramme: 'g', grammes: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', kilogramm: 'kg',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  // volume
  ml: 'ml', milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml', mililitre: 'ml', cc: 'ml',
  cl: 'cl', centiliter: 'cl', centilitre: 'cl',
  l: 'l', lt: 'l', ltr: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  tsp: 'tsp', tsps: 'tsp', tspn: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', 'tea spoon': 'tsp', 'tea spoons': 'tsp', tl: 'tsp', teel: 'tsp', teelöffel: 'tsp',
  'çay kaşığı': 'tsp', çk: 'tsp', 'ç.k': 'tsp', 'ç.kaşığı': 'tsp',
  tbsp: 'tbsp', tbsps: 'tbsp', tbspn: 'tbsp', tbs: 'tbsp', tbl: 'tbsp', tbls: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  'table spoon': 'tbsp', 'table spoons': 'tbsp',
  el: 'tbsp', essl: 'tbsp', eßl: 'tbsp', esslöffel: 'tbsp', eßlöffel: 'tbsp', 'yemek kaşığı': 'tbsp', 'çorba kaşığı': 'tbsp', yk: 'tbsp', 'y.k': 'tbsp', 'y.kaşığı': 'tbsp',
  cup: 'cup', cups: 'cup', c: 'cup',
  'fl oz': 'floz', floz: 'floz', 'fl. oz': 'floz', 'fluid ounce': 'floz', 'fluid ounces': 'floz',
  // counts
  piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece', ea: 'piece', stück: 'piece', stk: 'piece', st: 'piece', adet: 'piece', tane: 'piece',
  clove: 'clove', cloves: 'clove', zehe: 'clove', zehen: 'clove', diş: 'clove',
  slice: 'slice', slices: 'slice', scheibe: 'slice', scheiben: 'slice', dilim: 'slice',
  bunch: 'bunch', bunches: 'bunch', bund: 'bunch', demet: 'bunch', bağ: 'bunch',
  sprig: 'sprig', sprigs: 'sprig', zweig: 'sprig', zweige: 'sprig', stiel: 'sprig', stiele: 'sprig', dal: 'sprig',
  leaf: 'leaf', leaves: 'leaf', blatt: 'leaf', blätter: 'leaf', yaprak: 'leaf',
  pinch: 'pinch', pinches: 'pinch', prise: 'pinch', prisen: 'pinch', pris: 'pinch', pr: 'pinch', tutam: 'pinch', çimdik: 'pinch',
  dash: 'dash', dashes: 'dash', schuss: 'dash', spritzer: 'dash', damla: 'dash',
  can: 'can', cans: 'can', dose: 'can', dosen: 'can', kutu: 'can',
  stick: 'stick', sticks: 'stick', stange: 'stick', stangen: 'stick', çubuk: 'stick',
  // measures from the cupboard: never converted, because every cupboard has its own
  glass: 'glass', glasses: 'glass', 'su bardağı': 'glass', bardak: 'glass', sb: 'glass', 's.b': 'glass', 's.bardağı': 'glass', tasse: 'glass', tassen: 'glass',
  'tea glass': 'teaglass', 'tea glasses': 'teaglass', 'çay bardağı': 'teaglass', çb: 'teaglass', 'ç.b': 'teaglass', 'ç.bardağı': 'teaglass', teeglas: 'teaglass', teegläser: 'teaglass',
  'coffee cup': 'coffeecup', 'coffee cups': 'coffeecup', 'kahve fincanı': 'coffeecup', fincan: 'coffeecup',
  mokkatasse: 'coffeecup', mokkatassen: 'coffeecup',
  dessertspoon: 'dessertspoon', dessertspoons: 'dessertspoon', 'tatlı kaşığı': 'dessertspoon', 't.k': 'dessertspoon', 't.kaşığı': 'dessertspoon', dessertlöffel: 'dessertspoon',
  handful: 'handful', handfuls: 'handful', avuç: 'handful', handvoll: 'handful', 'hand voll': 'handful',
  packet: 'packet', packets: 'packet', package: 'packet', packages: 'packet', paket: 'packet', päckchen: 'packet', pck: 'packet', pkt: 'packet', pkg: 'packet',
};

/** "2 su bardagi un", "1 cay kasigi tuz": the Turkish measures from a keyboard without Turkish letters. */
const withoutMarks = (word: string) =>
  word.toLowerCase().replace(/[ışğç\u0307]/g, (letter) => ({ ı: 'i', ş: 's', ğ: 'g', ç: 'c' })[letter] ?? '');
const PLAIN_TURKISH: ReadonlyMap<string, Unit> = new Map(
  Object.entries(UNIT_ALIASES)
    .filter(([word]) => /[. ].*[ığ]$/.test(word))
    .map(([word, unit]) => [withoutMarks(word), unit]),
);

const VULGAR: Readonly<Record<string, number>> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4,
  '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6,
  '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const VULGAR_CLASS = '[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]';

// One number in any form a recipe writes it, longest form first:
// "1 1/2", "1 ½", "1½", "1/2", "1.5", "1,5", ".5", "½", "2". "⁄" is the Unicode fraction slash.
const NUMBER = new RegExp(
  `^(?:(\\d+)\\s+(\\d+)\\s*[/⁄]\\s*(\\d+)|(\\d+)\\s*(${VULGAR_CLASS})|(\\d+)\\s*[/⁄]\\s*(\\d+)|(\\d+(?:[.,]\\d+)?|[.,]\\d+)|(${VULGAR_CLASS}))`,
);

interface Read {
  value: number;
  /** How much of the text it took. */
  length: number;
}

function readNumber(text: string): Read | null {
  const m = NUMBER.exec(text);
  if (!m) return null;
  const [all, mixedWhole, mixedTop, mixedBottom, wholeBeforeVulgar, vulgarAfterWhole, top, bottom, decimal, vulgar] = m;
  let value: number | undefined;
  if (mixedWhole !== undefined && Number(mixedBottom) > 0) {
    value = Number(mixedWhole) + Number(mixedTop) / Number(mixedBottom);
  } else if (wholeBeforeVulgar !== undefined && vulgarAfterWhole !== undefined) {
    value = Number(wholeBeforeVulgar) + (VULGAR[vulgarAfterWhole] ?? 0);
  } else if (top !== undefined && Number(bottom) > 0) {
    // "11/2 cups" is 1½ with its space lost, never eleven halves.
    const lost = /^(\d)(\d)$/.exec(top);
    if (lost && /^[2348]$/.test(bottom!) && Number(lost[2]) < Number(bottom))
      value = Number(lost[1]) + Number(lost[2]) / Number(bottom);
    // "80/20 ground beef", "50/50 mix": what it consists of, not how much.
    else if (Number(top) >= Number(bottom)) return null;
    else value = Number(top) / Number(bottom);
  } else if (decimal !== undefined) {
    value = Number(decimal.replace(',', '.'));
  } else if (vulgar !== undefined) {
    value = VULGAR[vulgar];
  }
  if (value === undefined) {
    // A fraction over zero ("1/0"): read just the whole number in front of it.
    const whole = /^\d+/.exec(text);
    return whole ? { value: Number(whole[0]), length: whole[0].length } : null;
  }
  return { value, length: all.length };
}

/** Numbers written as words. "a" and "an" are not here: they count only in front of a measure (see `readWord`). */
const WORDS: Readonly<Record<string, number>> = {
  yarım: 0.5, çeyrek: 0.25, bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9,
  yarımşar: 0.5, birer: 1, ikişer: 2, üçer: 3,
  half: 0.5, quarter: 0.25, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  halbe: 0.5, halber: 0.5, halbes: 0.5, halben: 0.5, ein: 1, eine: 1, einen: 1, einer: 1, anderthalb: 1.5, eineinhalb: 1.5,
  zwei: 2, zweieinhalb: 2.5, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
};

/** These start like a number and are none: "ein paar Blätter", "bir miktar un", "half and half", "altı için" ("for the base"), "yarım yağlı süt", "five spice powder". */
const NO_NUMBER =
  /^(?:half\s*(?:and|&|fat)|quarter\s+pounder|ein\s+(?:paar|wenig|bisschen|bißchen|klein)|bir\s+(?:miktar|kaç|az|parça|de|gece)|altı\s+için|yarım\s+yağlı|(?:two|three|four|five|six|seven|nine|ten|twelve)[\s-](?:spice|cheese|grain|seed|bean)|(?:üç|dört|beş|yedi)\s+(?:peynir|baharat|tahıl|renk|türlü)\p{L}*)(?!\p{L})/iu;
/** "on adet", "on iki adet": ten and twelve in Turkish, but only in front of a measure — "on top" is English. */
const TURKISH_TEN = /^on\s+(?:(bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz)\s+)?(?=(?:adet|tane|dilim|yaprak|diş|dal|gram|gr|g|ml|yemek|çay|tatlı|çorba|su)(?!\p{L}))/iu;
const FIRST_WORD = /^(\p{L}+)\s+(?=\p{L}|[(\d]|[½⅓⅔¼¾⅛])/u;
/** "half a teacup", "a quarter of an onion", "yarım" needs nothing. */
const OF_A = /^(?:(?:a|an|of(?:\s+an?)?)\s+)/i;
/** What may stand between "a" and the measure: "a generous handful", "a small pinch". */
const SIZE = /^(?:(?:small|large|big|good|generous|tiny|heaped|level|scant|rounded)\s+)?/i;

/** The Turkish capital İ has no plain lower case ("i̇ki"), so it is lowered by hand first. */
const lower = (word: string) => word.replace(/İ/g, 'i').toLowerCase();

function wordValue(word: string): number | undefined {
  return WORDS[lower(word)] ?? WORDS[word.toLocaleLowerCase('tr')];
}

function readWord(text: string): Read | null {
  if (NO_NUMBER.test(text) || NO_NUMBER.test(text.toLocaleLowerCase('tr'))) return null;

  const ten = TURKISH_TEN.exec(text);
  if (ten) return { value: 10 + (ten[1] ? (wordValue(ten[1]) ?? 0) : 0), length: ten[0].length };

  const article = /^an?\s+/i.exec(text);
  if (article) {
    // "a half cup", "a pinch of salt", "an egg" — but not "a little salt" or "a few leaves".
    const rest = text.slice(article[0].length);
    const part = /^(half|quarter)\s+/i.exec(rest);
    if (part) {
      const of = OF_A.exec(rest.slice(part[0].length));
      return { value: wordValue(part[1]!)!, length: article[0].length + part[0].length + (of ? of[0].length : 0) };
    }
    const measured = rest.slice(SIZE.exec(rest)![0].length).split(' ');
    if (lookUpUnit(measured.slice(0, 1)) || lookUpUnit(measured.slice(0, 2)) || !rest.includes(' ')) {
      return { value: 1, length: article[0].length };
    }
    return null;
  }

  const first = FIRST_WORD.exec(text);
  const value = first ? wordValue(first[1]!) : undefined;
  if (!first || value === undefined) return null;
  let length = first[0].length;

  if (value < 1) {
    const of = OF_A.exec(text.slice(length));
    return { value, length: length + (of ? of[0].length : 0) };
  }
  // "eine halbe Zwiebel" is half an onion.
  const half = /^halbe[rsn]?\s+/i.exec(text.slice(length));
  if (half && value === 1) return { value: 0.5, length: length + half[0].length };
  return { value, length };
}

/** "½" after a whole number, in the ways it is written: "2 and 1/4", "1 & ½", "one and a half", "1 buçuk", "1-1/2", "1 einhalb". */
const AND_A_PART = /^\s*(?:(?:and|und|\+|&)\s*(?:an?\s+|eine?\s+)?|-\s*(?=\d+\s*[/⁄]|[½⅓⅔¼¾⅛⅜⅝⅞]))/i;
const PART_WORD = /^\s*(buçuk|einhalb|half|halb(?:e[rsn]?)?|quarter|viertel)(?!\p{L})\s*(?:an?\s+|of\s+)?/iu;

function readPart(text: string): Read | null {
  const joined = AND_A_PART.exec(text);
  const start = joined ? joined[0].length : 0;
  const rest = text.slice(start);
  const word = PART_WORD.exec(rest);
  if (word) {
    // "1 half onion" says half an onion, not one and a half: English and German need the "and".
    const alone = /^(?:buçuk|einhalb)$/i.test(word[1]!);
    if (!joined && !alone) return null;
    return { value: /^(?:quarter|viertel)$/i.test(word[1]!) ? 0.25 : 0.5, length: start + word[0].length };
  }
  if (!joined) return null;
  const number = readNumber(rest);
  return number && number.value < 1 ? { value: number.value, length: start + number.length } : null;
}

// The second half of a range: "-3", " – 3", "—3", " to 3", " bis 3", " veya 3".
const RANGE = /^\s*(?:[-–—]|(?:to|or|bis|oder|veya|ila|ya\s*da)(?=\s))\s*/i;
/** "ca. 200 g", "yaklaşık 2 su bardağı", "about 1 cup", "je 1 TL": said about the amount, and nothing to keep. */
const ABOUT = /^(?:ca\.?|circa|etwa|ungefähr|yaklaşık(?:\s+olarak)?|approx\.?|approximately|about|roughly|je|jeweils|\+\s*\/\s*-|±|~|≈)\s*(?=[\d.,½⅓⅔¼¾⅛]|\p{L}+\s)/iu;
/** "ggf. 3 EL Zucker", "evtl. 1 Ei", "optional: 2 tbsp honey": not needed, and kept as a note. */
const MAYBE = /^(ggf\.?|evtl\.?|eventuell|optional)\s*:?\s+(?=[\d½⅓⅔¼¾⅛])/i;
/** "1.000 g", "1,500 grams", "1.000-1.200 ml": the separator before three digits groups the thousands of a small measure. */
const SMALL = '\\s?(?:g|gr|gm|gram(?:m|me|mes|s)?|ml|cc|mill?ilit(?:er|re)s?)(?!\\p{L})';
const THOUSANDS = new RegExp(`^([1-9]\\d{0,2})[.,](\\d{3})(?=(?:\\s*(?:[-–—]|to\\s|or\\s|bis\\s|oder\\s|veya\\s|ila\\s)\\s*\\d[\\d.,]*)?${SMALL})`, 'iu');

function readThousands(text: string): Read | null {
  const thousands = THOUSANDS.exec(text);
  return thousands ? { value: Number(thousands[1]! + thousands[2]!), length: thousands[0].length } : null;
}

/** "5 6 bardak un", "2 3 diş sarımsak": spoken Turkish puts nothing between the two ends. */
const TURKISH_RANGE =
  /^\s+(\d{1,2})(?=\s+(?:(adet|tane|diş|dal|yaprak|demet|dilim|avuç|paket|parça|baş|kilo|damla|tutam)|((?:yemek|çorba|tatlı|çay)\s+ka[şs][ıi][ğg][ıi]|kaşık)|(?:su|çay)\s+barda[ğg][ıi]|bardak)(?!\p{L}))/iu;
/** "2 Drittel Tasse", "ein Viertel Liter", "one third cup": only in front of a measure — "ein Viertel Wein" is a quarter of a litre. */
const PART_OF = /^\s*(drittel|thirds?|viertel|quarters?|achtel|eighths?)\s+(?:of\s+)?(?:an?\s+)?/i;

export interface Quantity {
  qty: number;
  /** The upper end of a range, when there is one above `qty`. */
  upTo?: number;
  rest: string;
}

/** Reads the amount at the start of an ingredient line, and returns what follows it. Null when the line does not start with one. */
export function parseQuantity(text: string): Quantity | null {
  const start = text.trimStart();

  const first = readThousands(start) ?? readNumber(start) ?? readWord(start);
  if (!first) return null;
  let qty = first.value;
  let rest = start.slice(first.length);

  if (Number.isInteger(qty)) {
    const broken = PART_OF.exec(rest);
    const into = broken ? { d: 3, t: 3, v: 4, q: 4, a: 8, e: 8 }[broken[1]![0]!.toLowerCase()]! : 0;
    const part = readPart(rest);
    if (broken && qty < into && readUnit(rest.slice(broken[0].length)).unit) {
      qty /= into;
      rest = rest.slice(broken[0].length);
    } else if (part) {
      qty += part.value;
      rest = rest.slice(part.length);
    }
  }

  // "2-3 tomatoes", "iki veya üç": the second number is the upper end.
  let upTo: number | undefined;
  const dash = RANGE.exec(rest);
  // "1 2 su bardağı" and "3 4 su bardağı" may as well be a half and three quarters that lost their stroke.
  const spoken = TURKISH_RANGE.exec(rest);
  if (dash) {
    const behind = rest.slice(dash[0].length);
    const second = readThousands(behind) ?? readNumber(behind) ?? readWord(behind);
    if (second) {
      let length = second.length;
      const part = Number.isInteger(second.value) ? readPart(behind.slice(length)) : null;
      if (part) length += part.length;
      upTo = second.value + (part?.value ?? 0);
      rest = behind.slice(length);
    }
  } else if (spoken && Number(spoken[1]) === qty + 1 && qty >= (spoken[2] ? 1 : spoken[3] ? 2 : 4)) {
    upTo = qty + 1;
    rest = rest.slice(spoken[0].length);
  } else if (/^\s*\p{L}/u.test(rest) && !/^\d/.test(start)) {
    // "beş altı yaprak nane": two number words in a row are a range as well.
    const second = readWord(rest.trimStart());
    if (second && second.value > qty && qty >= 1 && !/^(?:an?|ein\p{L}*)\s/iu.test(rest.trimStart())) {
      upTo = second.value;
      rest = rest.trimStart().slice(second.length);
    }
  }

  rest = rest.trimStart();
  return upTo !== undefined && upTo > qty ? { qty, upTo, rest } : { qty, rest };
}

/** A word or phrase as a unit, or null: "Tbsp." -> tbsp, "YEMEK KAŞIĞI" -> tbsp. */
function lookUpUnit(words: readonly string[]): Unit | null {
  const phrase = words.join(' ').replace(/[.,:]+$/, '');
  // Handwritten American shorthand, where the case is all that tells them apart.
  if (phrase === 'T') return 'tbsp';
  if (phrase === 't') return 'tsp';
  // Plain lower-casing turns Turkish "I" into "i", so also try the Turkish rules ("KAŞIĞI" -> "kaşığı").
  return (
    UNIT_ALIASES[phrase.toLowerCase()] ??
    UNIT_ALIASES[phrase.toLocaleLowerCase('tr')] ??
    PLAIN_TURKISH.get(withoutMarks(phrase)) ??
    null
  );
}

/** The unit in the next one, two or three words, longest first, and what follows it. */
export function readUnit(text: string): { unit: Unit | null; written: string; rest: string } {
  const words = text.split(' ').filter(Boolean);
  // "2 St. Louis ribs" come from a city, "2 St. Eier" are two pieces.
  for (let n = /^St\.? Louis/i.test(text) ? 0 : Math.min(3, words.length); n >= 1; n--) {
    const unit = lookUpUnit(words.slice(0, n));
    if (unit) return { unit, written: words.slice(0, n).join(' '), rest: words.slice(n).join(' ') };
  }
  return { unit: null, written: '', rest: words.join(' ') };
}

/** Index of the first comma that is neither inside parentheses nor inside a number, or -1. */
function firstTopLevelComma(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0 && !/\d,\d/.test(text.slice(Math.max(0, i - 1), i + 2))) return i;
  }
  return -1;
}

/** What follows the comma in "salt, to taste" or "Petersilie, gehackt", as opposed to "salt, pepper, paprika". */
const REMARK =
  /^\(|^(?:to|for|or|as|like|such|e\.g|optional|fresh|plus|nach|zum|zur|für|oder|wie|z\.\s?b|evtl|frisch|fein|grob|isteğe|arzuya|damak|veya)(?!\p{L})|\p{L}(?:ed|ly)(?!\p{L})|(?:^|\s)ge\p{L}+(?:t|en)(?!\p{L})|(?:için|göre|bağlı|m[ıiuü]ş|kadar)$/iu;

/** Whether a part between two commas names another ingredient: short, and no remark about the one before. */
function isOneMore(part: string): boolean {
  if (part.includes(':') || part.split(' ').length > 5) return false;
  return !REMARK.test(part) || /(?:pepper|pfeffer|biber)$/i.test(part);
}

const LIKE =
  '(?:large|small|medium(?:-sized)?|big|ripe|fresh|firm|boneless|skinless|bone-in|skin-on|unsalted|thick|thin|gro(?:ß|ss)e?[rsnm]?|kleine?[rsnm]?|mittelgro(?:ß|ss)e?[rsnm]?|reife?[rsnm]?|frische?[rsnm]?|feste?[rsnm]?|dicke?[rsnm]?|büyük|küçük|orta(?:\\s+boy)?|iri|olgun|taze|kalın)';
/** "2 large, ripe avocados", "1½ lbs boneless, skinless chicken breasts": what it is like, and not yet what it is. */
const ONLY_LIKE = new RegExp(`^${LIKE}(?:\\s+${LIKE})*$`, 'iu');

/**
 * Splits "onion, finely chopped" and "tomatoes (canned)" into name and note.
 *
 * Without an amount a comma can also join a list — "Salz, Pfeffer, Paprika",
 * "tuz, karabiber" — and cutting that at the comma would leave all but the
 * first thing off the shopping list. So there the rest must read like a remark.
 */
function splitNote(text: string, counted: boolean): { name: string; note?: string } {
  let name = text;
  const notes: string[] = [];

  let comma = firstTopLevelComma(name);
  while (counted && comma !== -1 && ONLY_LIKE.test(readUnit(name.slice(0, comma)).rest)) {
    const next = firstTopLevelComma(name.slice(comma + 1));
    comma = next === -1 ? -1 : comma + 1 + next;
  }
  if (comma !== -1) {
    const behind = name.slice(comma + 1).trim();
    if (!counted && behind.replace(/\.$/, '').split(/\s*,\s*/).some(isOneMore)) return { name };
    notes.push(behind.replace(/^\(([^()]*)\)$/, '$1'));
    name = name.slice(0, comma).trim();
  }
  const paren = /^(.*?)\s*\(([^()]*)\)$/.exec(name);
  if (paren && paren[1]) {
    // "tomatoes (canned), drained": the bracket is a note too, and comes first.
    notes.unshift(paren[2]!.trim());
    name = paren[1].trim();
  }

  const note = notes.filter(Boolean).join(', ');
  return note ? { name, note } : { name };
}

const AMOUNT = `(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*${VULGAR_CLASS}|\\d+\\s*[/⁄]\\s*\\d+|\\d+(?:[.,]\\d+)?|${VULGAR_CLASS})(?:\\s*[-–—]\\s*\\d+(?:[.,]\\d+)?)?`;
/** "Mehl: 500 g", "Eggs – 4 medium", "Tuz: yarım çay kaşığı": a list in two columns. */
const LISTED = /^(\p{L}[^:\d]*?(?:\s*\([^)]*\))?)\s*(?::|\s[-–—])\s*(?=\S)(.*)$/u;
/** "Mehl 500g", "Zeytinyağı 5 yemek kaşığı", "Vanilla (2 tsp)", "Mehl (Type 405) 250 g": trusted only when the line ends in a unit. */
const TRAILING = new RegExp(`^(\\p{L}[^\\d:()]*?(?:\\([^()]*\\))?)(?:\\s+|\\s*(?=\\())(?:ca\\.?\\s*)?\\(?(${AMOUNT})\\s*(\\p{L}+\\.?(?:\\s\\p{L}+)?)\\)?$`, 'u');
/** "Un 500 gr (elenmiş)", "Havuç 3 adet/300 gr", "Tuz 1 çay kaşığı, silme": something more is said behind the amount. */
const SAYS_MORE = new RegExp(`^(.*\\d.*?\\p{L}\\.?)\\s*(?:(\\([^()]*\\))|/\\s*(${AMOUNT}\\s*\\p{L}+\\.?)|,\\s*(\\p{L}[^\\d]*))$`, 'u');
/** "Eier 3", "Eggs x3": a small number at the end is a count. */
const COUNT_BEHIND = /^(\p{L}[^\d:()]*?\p{L})\s+(?:[x×]\s*)?([1-9]|1[0-2])$/iu;
/** "Omega 3", "Mehl Type 1", "whole chicken, cut into 8 pieces", "Kaffee für 2 Tassen": the number behind says something else. */
const SAYS_ELSE =
  /(?:^|\s)(?:omega|vitamin(?:\s\p{L})?|type?|tip|nr|no|size|größe|stufe|in|into|for|für|zu|auf|mit|with|at|step|schritt|adım|part|teil|bölüm|kat|layer|schicht)$/iu;
/** "Topping: 200 g Feta", "Sos için: 2 yemek kaşığı yoğurt": where it goes, not what it is. */
const PART_LABEL =
  /^(?:(?:für|for|zum|zur|to)\s.+|.+\siçin|(?:the\s+)?(?:toppings?|dressing|sauce|marinade|glaze|garnish|filling|dough|frosting|icing|crust|base|salad)|so(?:ß|ss)e|füllung|teig|belag|boden|guss|creme|salat|garnitur|deko(?:ration)?|glasur|außerdem|ausserdem|zusätzlich|extras?|üzeri(?:ne)?|sosu?|harcı?|harç|içi|hamuru?|kreması?|tabanı?|şerbeti?|süslemek|servis|.+\sicin|uzeri(?:ne)?|harci?|ici)$/iu;

/** "Backofen: 180 °C", "Ruhezeit: 2 Stunden": nothing to buy. */
const NOT_COUNTED = /^(?:[%°]|(?:stunden?|std|minuten?|min|tage?|hours?|hrs?|minutes?|mins?|days?|saat|dakika|dk|gün|grad|degrees?|derece)(?!\p{L}))/iu;
/** "Salat: 1 Kopf", "Creme: 1 Becher": the name is the food after all, and no part of the dish. */
const CONTAINER =
  /^(?:kopf|köpfe|becher|dosen?|packung(?:en)?|pc?kg?\.?|tüten?|beutel|glas|gläser|flaschen?|tuben?|heads?|bags?|bunch(?:es)?|tubs?|pots?|jars?|cans?|tins?|bottles?|cartons?|packets?|sachets?|envelopes?|baş|kutu|paket|poşet|kavanoz|şişe|demet)$/iu;

/** "Pfund" in "Kartoffeln: 2 Pfund", "breasts" in "Chicken: 2 breasts, skinless"; a remark ("4 medium", "1 chopped") is none. */
function countedIn(text: string): string {
  const words = /^[^,(]*[^,(\s]/.exec(text)?.[0] ?? '';
  const spoonful = SPOONFUL.exec(words);
  if (spoonful && readUnit(words.slice(spoonful[0].length)).unit) return words;
  // "2 x 400g tins", "4 Filets à 150 g"
  const most = /^[x×]\s?\d|\sà\s\d/i.test(words) ? 4 : 2;
  if (words.split(' ').length <= most && !REMARK.test(words) && !ONLY_LIKE.test(words)) return words;
  const [first = ''] = words.split(' ');
  return CONTAINER.test(first) ? first : '';
}

/** The same line with the amount moved to the front, when it stands behind the name; otherwise null. */
function amountFirst(text: string): string | null {
  const [, name = '', column = ''] = LISTED.exec(text) ?? [];
  const said = column.replace(ABOUT, '');
  const quantity = parseQuantity(said);
  if (quantity && !NOT_COUNTED.test(quantity.rest)) {
    const amount = said.slice(0, said.length - quantity.rest.length).trim();
    const behind = quantity.rest.replace(OTHER_SYSTEM, '$1 ');
    const { unit, written, rest } = readUnit(behind);
    // "Tipp: eine Prise Salz dazu" is a sentence. So a number in words needs a unit, and nothing but a remark behind it.
    const [isWord, goesOn] = [/^\p{L}/u.test(said), /^\p{L}/u.test(rest) && !/,$/.test(written)];
    const counted = unit ? '' : countedIn(rest);
    if ((unit || !isWord) && goesOn && PART_LABEL.test(name) && !CONTAINER.test(rest)) return `${amount} ${behind}, ${name}`;
    if (!isWord || (unit && !goesOn)) {
      const note = rest.slice(counted.length).replace(/^[,\s]+/, '').replace(/^\(([^()]*)\)$/, '$1');
      return `${amount} ${unit ? `${written.replace(/[,:]+$/, '')} ` : counted && `${counted} `}${name}${note ? `, ${note}` : ''}`.replace(BIG_ONE, big);
    }
  }
  const count = COUNT_BEHIND.exec(text);
  if (count && !SAYS_ELSE.test(count[1]!)) return `${count[2]} ${count[1]}`;
  const trailing = TRAILING.exec(text);
  if (trailing && !SAYS_ELSE.test(trailing[1]!)) {
    const { unit, rest } = readUnit(trailing[3]!);
    if (unit && !rest) return `${trailing[2]} ${trailing[3]} ${trailing[1]!.trim()}`;
  }
  const more = text.length <= 200 ? SAYS_MORE.exec(text) : null;
  const front = more && !/[(,]/.test(more[1]!) ? amountFirst(more[1]!) : null;
  if (front) return `${front}, ${more![3] ?? more![4] ?? more![2]!.slice(1, -1)}`;
  return null;
}

/** What a line starts with in a pasted list: a dash, a bullet, a tick box, a little picture. */
const BULLET = /^(?:[\s\-•*–—·◦‣○●▢□▪▫■☐☑✓✔➤►▶→]|\p{Extended_Pictographic}|[\uFE0F\u200D]|[\u{1F3FB}-\u{1F3FF}])+/u;
/** How full the spoon is: said between the number and the unit ("1 gehäufter TL"), and kept as a note. */
const SPOONFUL = /^(gestr(?:\.|ichen(?:e[rsn]?)?)|geh(?:\.|äuft(?:e[rsn]?)?)|heap(?:ed|ing)|level|rounded|scant|generous|silme|tepeleme|dolu)\s+/i;
/** The same amount in the other system: "100g/3½oz", "250ml/9fl oz". The app converts by itself. */
const OTHER_SYSTEM =
  /^(kg|g|ml|cl|l|cm|oz|lb)\s*\/\s*[\d½⅓⅔¼¾⅛][\d½⅓⅔¼¾⅛.,\s]*(?:lb\s*[\d½¼¾]*\s*oz|fl\.?\s?oz|oz|lb|pints?|pt|cups?|in(?:ch)?|g|kg|ml|l)\b\.?\s*/i;
/** "2 tbsp (30 g) ghee", "1 (14 oz) can": the size in brackets, between the amount and the name. */
const SIZE_IN_BRACKETS = /^\(([^()]*)\)\s*(?=\p{L})/u;
/** "250 gMehl", "2 ELÖl": the unit and the name run together. */
const GLUED_UNIT = /^(kg|g|ml|cl|l|EL|TL)(?=\p{Lu}\p{Ll})/u;
/** What may touch a number without a unit after it: "2x eggs", "100g/3½oz butter", "250gMehl". */
const MEASURED = /^(?:[x×](?=[\s\d])|(?:kg|g|ml|cl|l|EL|TL)(?:\s*\/|\p{Lu}\p{Ll}))/u;

/** "+ 2 tbsp", "/ 125 g" or, behind "1 kg", just "200 g": a second amount between the first one and the name. */
const SECOND = /^(?:(\+|plus|and|und|ve|&|minus|\/)\s*)?(?=[\d½⅓⅔¼¾⅛⅜⅝⅞])/iu;
/** "1 cup/125 g flour", "1 TL, gestr. Zimt": the stroke or the comma is no part of the unit. */
const CUT_OFF = /^((?:\p{L}+\s){0,2}?\p{L}+\.?)(?:(?=\/\s?[\d½⅓⅔¼¾⅛⅜⅝⅞])|(,)\s+(?=\p{L}))/u;
/** What a scale or a jug shows. */
const EXACT: ReadonlySet<Unit> = new Set(['g', 'kg', 'oz', 'lb', 'ml', 'cl', 'l']);
/** "1 kg 200 g", "1 lb 4 oz": the smaller unit goes on where the bigger one ends. */
const GOES_ON: Partial<Record<Unit, Unit>> = { kg: 'g', lb: 'oz', l: 'ml' };

/**
 * Reads the second amount of "1 cup + 2 tbsp sugar", where `first` is
 * `1 cup`: how much it adds in the unit of the first, what to keep of it as a
 * note, and the rest of the line.
 */
function readSecond(text: string, qty: number, unit: Unit, first: string): { more: number; note: string; rest: string } | null {
  const joined = SECOND.exec(text);
  const second = joined && parseQuantity(text.slice(joined[0].length));
  if (!second) return null;
  const { unit: other, rest } = readUnit(second.rest);
  const by = joined[1]?.toLowerCase();
  // "7 g/1 sachet yeast"
  const [, thing = '', named = ''] = (by === '/' && /^(\S+)\s+(\p{L}.*)$/u.exec(second.rest)) || [];
  if (CONTAINER.test(thing)) return { more: 0, note: text.slice(joined[0].length, -named.length).trim(), rest: named };
  if (!other || !rest || !isMeasure(other)) return null;

  const amount = text.slice(joined[0].length, text.length - rest.length).trim();
  if (by === 'minus') return { more: 0, note: `minus ${amount}`, rest };
  const alike = unitFamily(unit) === unitFamily(other) && unitFamily(unit) !== 'count';
  /** The second amount, in the unit of the first. */
  const inFirst = unit === other ? second.qty : alike ? (second.qty * baseFactor(other)!) / baseFactor(unit)! : 0;
  // "1 cup / 240 ml" says the same twice, and the app converts by itself; "1 cup / 125 g" does not.
  if (by === '/') return { more: 0, note: Math.abs(inFirst / qty - 1) < 0.1 ? '' : amount, rest };
  const isSum = unit === other || (alike && EXACT.has(unit) && EXACT.has(other));
  if (!by) return isSum && GOES_ON[unit] === other ? { more: inFirst, note: '', rest } : null;
  // "200 g + 50 g" is 250 g to buy. "1 cup + 2 tbsp" stays as it is: nobody has a cup for the sum.
  return isSum && second.upTo === undefined
    ? { more: inFirst, note: `${first} + ${amount}`, rest }
    : { more: 0, note: `+ ${amount}`, rest };
}

/** "je 1 TL Salz und Pfeffer", "1'er çay kaşığı tuz, karabiber", "1 tsp each cumin, coriander": the amount counts for each of them. */
const OF_EACH: readonly (readonly [RegExp, string])[] = [
  [/^()(?:je|jeweils)\s+(?=\d|[½⅓⅔¼¾⅛]|(?!nach\s)\p{L}+\s)/iu, 'jeweils'],
  [/^(\d+\s)(?:er|ar|şer|şar)\s+(?=\p{L})/iu, 'her birinden'],
  [/^()(?=(?:yarımşar|birer|ikişer|üçer)\s)/iu, 'her birinden'],
  [/^(\S+\s\S+\s)each:?\s+(?=\p{L})/iu, 'each'],
];
const SEVERAL = /,|\s(?:und|and|ve|&)\s/i;
/** "Butter und Zucker: je 200 g", "Tuz, karabiber: birer tutam", "Soy sauce, honey: 1 tbsp each". */
const EACH_BEHIND =
  /^(\p{L}[^:\d]*?)(?:\s*:|\s+[-–—]|(?=\s(?:je|jeweils)\s))\s*((?:je|jeweils)\s+(?:[\d½⅓⅔¼¾⅛]|(?:ein|zwei|drei|halbe)\p{L}*\s).*|(?:birer|ikişer|üçer|yarımşar)\s.+|[\d½⅓⅔¼¾⅛]\S*\s\S+\seach)$/iu;
/** "1 gr. Dose Tomaten", "2 gr Zwiebeln", "½ gr. Zwiebel": short for "große", and no gram. */
const BIG_ONE =
  /^((?:1?\d(?:\s?(?:\/|-|–|bis)\s?\d)?|\d\s\d\/\d|\d[.,]5|\d?\s?[½¼¾])\s?)gr\.?\s+(?=(Dosen?|Zehen?|Pc?kg?|Zwiebeln?|Schalotten?|Bund|Packung|Packungen|Becher|Glas|Gläser|Stangen?|Ei(?:er)?|Kartoffeln?|Tomaten?|Äpfel|Apfel|Paprika(?:schoten?)?(?!\s?(?:pulver|edel|rosen|scharf|süß|geräuchert))|Möhren?|Karotten?|Gurken?|Zucchini|Auberginen?|Zitronen?|Orangen?|Bananen?|Knoblauchzehen?|Flaschen?|Tassen?|Kopf|Köpfe|Scheiben?)(?!\p{L}))/u;
const big = (_: string, number: string, thing: string) => {
  const isOne = /^(?:1|0[.,]5|1\s?\/\s?\d|[½¼¾])$/.test(number.trim());
  return `${number}${!isOne ? 'große' : /^(?:Bund|Becher|Apfel|Kopf)$/.test(thing) ? 'großer' : /^(?:Glas|Ei)$/.test(thing) ? 'großes' : 'große'} `;
};

/** Reads one ingredient line — typed, pasted or imported — into quantity, unit, name and note. */
export function parseIngredient(source: string): ParsedIngredient {
  const typed = source
    .replace(BULLET, '')
    // "1'er", "2şer": one each, two each. "5er Pack" is German.
    .replace(/^(\d+)(?:\s*['’]\s*(?=(?:er|ar|şer|şar)\s)|(?=(?:er|ar|şer|şar)\s+(?:çay|yemek|tatlı|çorba|su|tutam|avuç|adet|tane|diş|dal|demet|gram|gr)(?!\p{L})))/iu, '$1 ')
    // "1 cup [240 ml] oil": square brackets say the same as round ones.
    .replace(/\[([^\][]*)\]/g, '($1)')
    // "1yumurta", "2elma": nothing that is sold as "7up" is spelled out so far. "1 gr. Dose" is a big one.
    .replace(/^(\d{1,2})(?=\p{Ll}{4})/u, '$1 ')
    .replace(BIG_ONE, big)
    // "tuz,karabiber"; in "1,5" it is no comma.
    .replace(/,(?=\p{L})/gu, ', ')
    // Notes some plugins put in brackets twice: "((Type 405))".
    .replace(/\({2,}/g, '(')
    .replace(/\){2,}/g, ')')
    // A footnote star, or the full stop of a list written like a sentence.
    .replace(/\s*\*+$/, '')
    .replace(/(\p{L}{3})\.\s*$/u, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const [, names = '', eachBehind = ''] = EACH_BEHIND.exec(typed) ?? [];
  // "zum Würzen: je eine Prise Salz, Pfeffer": here the names follow, and in front stands what they are for.
  const use = SEVERAL.test(eachBehind) ? names : '';
  const line = !eachBehind ? typed : use ? eachBehind : `${eachBehind} ${names}`;
  const each = OF_EACH.find(([pattern]) => pattern.test(line));
  const text = each ? line.replace(each[0], '$1') : line;

  const maybe = MAYBE.exec(text);
  let amount = text.slice(maybe?.[0].length ?? 0).replace(ABOUT, '');
  let quantity = parseQuantity(amount);
  // "7UP", "3in1": digits that belong to a name.
  if (quantity && /^\d+\p{L}/u.test(amount) && !MEASURED.test(quantity.rest) && !readUnit(quantity.rest).unit) quantity = null;
  if (!quantity) {
    amount = amountFirst(text) ?? '';
    quantity = parseQuantity(amount);
  }
  if (!quantity) return { qty: null, unit: null, ...splitNote(text, false) };
  const number = amount.slice(0, amount.length - quantity.rest.length).trim();

  const notes: string[] = maybe ? [maybe[1]!] : [];
  let rest = quantity.rest
    // "2 x onion": a times sign that multiplies nothing.
    .replace(/^[x×]\s+(?!\d)/i, '')
    .replace(GLUED_UNIT, '$1 ');
  // "1 Zwiebel(n)", "2 Knoblauchzehe(n)": the ending belongs to the word.
  const many = quantity.qty > 1;
  rest = rest.replace(/(\p{L})\((\p{L}{1,3})\)/gu, (_, letter: string, ending: string) => (many ? letter + ending : letter));
  const other = OTHER_SYSTEM.exec(rest);
  if (other) rest = `${other[1]} ${rest.slice(other[0].length)}`;
  const cut = CUT_OFF.exec(rest);
  const before = cut && lookUpUnit(cut[1]!.split(' '));
  // In "2 cloves, crushed" the cloves are the ingredient, but nobody cooks a spoon.
  if (before && !(cut[2] && unitFamily(before) === 'count')) rest = `${cut[1]} ${rest.slice(cut[0].length)}`;
  const spoonful = SPOONFUL.exec(rest);
  if (spoonful && readUnit(rest.slice(spoonful[0].length)).unit) {
    notes.push(spoonful[1]!);
    rest = rest.slice(spoonful[0].length);
  }
  const size = SIZE_IN_BRACKETS.exec(rest);
  if (size && readUnit(rest.slice(size[0].length)).unit) {
    notes.push(size[1]!.trim());
    rest = rest.slice(size[0].length);
  }

  // The note goes first: in "2 cloves, crushed" the cloves are the ingredient.
  const split = splitNote(rest, !each);
  // "200g" and "2EL" need nothing special: parseQuantity already returns "g flour" / "EL Olivenöl".
  // "1 T. Mehl" is a cup ("Tasse") in a German grandmother's hand, "1 T. Brown Sugar" a spoon: the letter stays.
  const isOpen = /^T\.\s+\p{Lu}/u.test(split.name);
  const { unit, written, rest: named } = isOpen ? { unit: null, written: '', rest: split.name } : readUnit(split.name);
  if (each && SEVERAL.test(named)) notes.push(each[1]);
  if (use) notes.push(use);

  let { qty, upTo } = quantity;
  let measure = unit;
  let name = named.replace(/^of (the )?/i, '');
  // "2,5 çay kaşığı kadar tuz": about so much.
  if (unit) name = name.replace(/^kadar\s+(?=\p{L})/iu, '');
  const second = unit && upTo === undefined ? readSecond(name, qty, unit, `${number} ${written}`) : null;
  if (second) {
    qty += second.more;
    notes.push(second.note);
    name = second.rest;
  }
  // "1 TL gestr. Salz": the same word behind the unit.
  const full = unit ? SPOONFUL.exec(name) : null;
  if (full) {
    notes.push(full[1]!);
    name = name.slice(full[0].length);
  }
  const again = unit ? SIZE_IN_BRACKETS.exec(name) : null;
  if (again) {
    notes.push(again[1]!.trim());
    name = name.slice(again[0].length);
  }
  if (unit && !name) {
    // "2 cloves": the word was the ingredient, not a unit.
    measure = null;
    name = written;
  } else if (!unit && /^pfund(?!\p{L})/iu.test(name)) {
    // A German pound is 500 g, not the 454 g of an English one.
    measure = 'g';
    qty *= 500;
    if (upTo !== undefined) upTo *= 500;
    name = name.replace(/^pfund\s*/i, '') || name;
  } else if (!unit && /^(?:dl|deziliter|decilit(?:er|re)s?|desilitre)\s+\p{L}/iu.test(name)) {
    // Swiss recipes count in tenths of a litre.
    measure = 'ml';
    qty *= 100;
    if (upTo !== undefined) upTo *= 100;
    name = name.replace(/^\S+\s+/, '');
  }

  const note = [split.note, ...notes].filter(Boolean).join(', ');
  return { qty, ...(upTo !== undefined ? { upTo } : {}), unit: measure, name, ...(note ? { note } : {}) };
}
