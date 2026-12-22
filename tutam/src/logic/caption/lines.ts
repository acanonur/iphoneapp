/**
 * A caption as lines, and what each line is: an ingredient, something to do, a
 * heading, the name of the dish, advertising, or just talk.
 */

import {
  clean,
  commands,
  CUP_SIZE,
  DURATION,
  EN_DE_FOR,
  fold,
  H_INGREDIENTS,
  H_OTHER,
  H_RECIPE,
  H_STEPS,
  isThingForUse,
  KERNEL,
  type Lang,
  LEAD_UNIT,
  LEADING_MARK,
  leadingAmount,
  NUMBER,
  OVEN,
  PAN,
  PART,
  PICTURE,
  PICTURES,
  plain,
  PROMO,
  SENTENCE,
  TAIL_AMOUNT,
  tellsToDo,
  TR_FOR,
  UNIT,
  USE_AND_FOOD,
  wordCount,
} from './words';
import { minutesIn } from '../steps';
import { runTogether } from './runTogether';

// ---------------------------------------------------------------- lines

export interface Line {
  /** As written, without bullet, number, pictures at either end, and hashtags at the end. */
  text: string;
  /** `text` in small ASCII letters, character for character. */
  f: string;
  bullet: boolean;
  number: number | null;
  blankBefore: boolean;
  /** Link, account name, time mark, or nothing but hashtags. */
  noise: boolean;
  /** Ends in ":" or ";". */
  colon: boolean;
}

const KEYCAP = /^((?:\d\ufe0f?\u20e3)+)\s*[.):-]?\s*/;
/** "2-Hamuru yoğurun" is step 2; "3-Zutaten-Kuchen" and "5-minute mug cake" are names. */
const STEP_NUMBER =
  /^(?:(?:step|schritt|adım|adim)\s*(\d{1,2})\s*[.):-]?|(\d{1,2})\s*(?:[.)](?=\s|[^\d\s])|-(?!\p{L}+-\p{L}|(?:ingredients?|minutes?|hours?|pot|pan|layer|cheese|way|bean)(?!\p{L}))(?=\s*\p{L}{3}|\s+\p{L})))\s*/iu;
/** "3Hamuru yoğurun" is step 3; "2EL Öl" is not step 2. */
const GLUED_NUMBER = /^(\d{1,2})(?=\p{Lu}\p{Ll}{2})/u;
export const LINK =
  /https?:\/\/|www\.|(?:^|[\s(])[a-z0-9-]+\.(?:com|de|net|org|co|tv|me|ly|com\.tr)(?:\/\S*)?(?=$|[\s),.!])/i;

function toLine(raw: string, blankBefore: boolean): Line | null {
  let text = raw.trim(),
    number: number | null = null,
    bullet = false;
  const strip = () => {
    const m = LEADING_MARK.exec(text);
    if (m && m[0].trim()) {
      bullet = true;
      text = text.slice(m[0].length);
    }
    text = text.trim();
  };
  const count = () => {
    const k = KEYCAP.exec(text);
    if (k) {
      number = Number(k[1]!.replace(/\D/g, ''));
      text = text.slice(k[0].length);
      return;
    }
    const n = STEP_NUMBER.exec(text) ?? GLUED_NUMBER.exec(text);
    if (n) {
      number = Number(n[1] ?? n[2]);
      text = text.slice(n[0].length);
    }
  };
  count();
  strip();
  if (number === null) {
    count();
    if (number !== null) strip();
  }

  let noise = false;
  const link = LINK.exec(text);
  if (link) {
    // "bei 180° 45 Minuten backen … www.example.com": keep the instruction, drop the advertisement.
    const before = text.slice(0, link.index);
    if ((OVEN.test(fold(before)) && tellsToDo(before)) || (leadingAmount(fold(before)) && wordCount(before) <= 10))
      text = before;
    else noise = true;
  }
  const tags = text.match(/#[^\s#]+/g)?.length ?? 0;
  const untagged = text.replace(/(?:\s*#[^\s#]+)+\s*$/u, '');
  if (tags && !/\p{L}/u.test(untagged.replace(/#[^\s#]+/g, ''))) noise = true;
  if (tags >= 3 && /^#/.test(text)) noise = true;
  if (
    /^@\S+\s*$/.test(text) ||
    /^\S+@\S+$/.test(text) ||
    /^\(?\d{1,2}:\d{2}/.test(text) ||
    /^\d{1,2}\/\d{0,2}$/.test(text)
  )
    noise = true;
  if (tags && !noise) text = untagged;
  // "20417", "12": the number of an advertisement or of a page.
  if (/^[\d\s.]+$/.test(text)) return null;
  text = text
    .replace(new RegExp(`(?:\\s|${PICTURE})+$`, 'u'), '')
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[*"“”\s]+|[*"“”/\s]+$/g, '')
    .trim();
  if (!text) return null;
  return { text, f: fold(text), bullet, number, blankBefore, noise, colon: /[:;：]$/.test(text) };
}

/** Headings that the text runs into: "Zutaten: 500 g Mehl, 2 Eier. Zubereitung: Alles ..." */
const INLINE_HEADING = new RegExp(
  "(^|[\\s.!?)])((?:(?:What )?(?:Y|y)ou(?:'ll|’ll| will)? need|(?:Du|du) brauchst|(?:Ihr|ihr) (?:braucht|benötigt)|" +
    'Zutaten(?:liste)?|Zubereitung|Anleitung|Ingredients?|Instructions|Directions|Method|Malzemeler|Malzeme [Ll]istesi|Yap[ıi]l[ıi][şs][ıi]|Haz[ıi]rlan[ıi][şs][ıi]' +
    '|ZUTATEN|ZUBEREITUNG|ANLEITUNG|INGREDIENTS|INSTRUCTIONS|DIRECTIONS|METHOD|MALZEMELER|YAPILI[ŞS]I|HAZIRLANI[ŞS]I)' +
    '(?:\\s*\\([^)]{1,30}\\)|\\s+für\\s[^:.!?\\n]{1,40}|\\s+for\\s[^:.!?\\n]{1,40})?\\s*[:;：])(?!//)',
  'g',
);

/** "… auskühlen lassen. Tipp: Schmeckt auch mit Nüssen. Arbeitszeit: 20 Min.": what stands behind the method. */
const INLINE_LABEL =
  /([.!?)])\s+((?:Tipps?|Hinweise?|Notizen?|Tips?|Notes?|Notlar?|Not|Püf [Nn]oktası|İpucu|Arbeitszeit|Backzeit|Kochzeit|Gesamtzeit|Ruhezeit|Prep time|Cook time|Total time|Hazırlama süresi|Pişirme süresi)\s*:)/g;

/** "Creamy mushrooms 🍄 Clean the mushrooms and ...": the name, a picture, and then the text. */
const NAME_AND_TEXT = new RegExp(
  `^((?:(?!${PICTURE}).){4,60}?[\\p{L})!])\\s*(?:${PICTURE}|\\s)*${PICTURE}(?:${PICTURE}|\\s)*(?=[\\p{Lu}\\d½⅓⅔¼¾])(.+)$`,
  'u',
);

function splitRaw(line: string): string[] {
  let parts = [line];
  const opening = NAME_AND_TEXT.exec(line);
  if (
    opening &&
    wordCount(opening[1]!) <= 7 &&
    wordCount(opening[2]!) >= 8 &&
    !commands(opening[1]!) &&
    // "Chicken 🍗 500 g, cut into small pieces": one ingredient.
    (/^\p{Lu}/u.test(opening[2]!) || (commaItems(opening[2]!.split(/[.!]\s/)[0]!, false)?.length ?? 0) >= 3)
  )
    parts = [opening[1]!, opening[2]!];
  // "🍅 2 tomatoes 🧅 1 onion 🧄 3 cloves garlic": pictures as bullets.
  const pictured = line
    .split(PICTURES)
    .map((x) => x.trim())
    .filter((x) => /\p{L}/u.test(x));
  if (pictured.length >= 3 && pictured.filter((x) => leadingAmount(fold(x))).length >= pictured.length * 0.6)
    return pictured;
  // "🌺 Sos: 1 yemek kaşığı … 🌺 Köftesi için; Yarım kg …": a picture before every part of the dish.
  if (pictured.length >= 2 && pictured.filter((x) => runTogether(x)).length >= 2) return pictured;
  const cut = (at: RegExp, min: number) => {
    parts = parts.flatMap((p) => {
      const s = p
        .split(at)
        .map((x) => x.trim())
        .filter(Boolean);
      return s.length >= min ? s : [p];
    });
  };
  // "• 300 gram nohut• 2 yemek kaşığı tahin"
  if ((line.match(/[•▪●✅✔🔸🔹]/gu)?.length ?? 0) >= 2) cut(/(?=[•▪●✅✔🔸🔹])/u, 2);
  // "* 1 orta boy soğan * tuz * kimyon", "- 500 g Mehl - 2 Eier - Salz"
  parts = parts.flatMap((p) => {
    const mark = /^\s*([*–-])\s/.exec(p)?.[1];
    const items = mark ? p.split(new RegExp(`(?:^|\\s)\\${mark}\\s+`)).filter((x) => x.trim()) : [];
    return items.length >= 3 && items.filter((x) => leadingAmount(fold(x.trim()))).length >= 2 ? items : [p];
  });
  // "60 g Butter / 2 Eier / kurz mixen"
  if ((line.match(/\s\/\s/g)?.length ?? 0) >= 3) cut(/\s\/\s/, 4);
  // "1. Heat the oven. 2. Beat the eggs."
  parts = parts.flatMap((whole) => {
    // "… Nasıl yapılır? 1. Soğanı doğrayın. 2. …": the numbers begin in the middle.
    const inside = /[.!?:;]\s+(?=1[.)]\s+\p{L})/u.exec(whole);
    const begin = inside && /\s2[.)]\s+\p{L}/u.test(whole.slice(inside.index)) ? inside.index + inside[0].length : 0;
    const p = whole.slice(begin);
    const first = /^\s*(\d{1,2})[.)]\s/.exec(p);
    if (!first) return [whole];
    const out: string[] = begin ? [whole.slice(0, begin)] : [];
    let n = Number(first[1]),
      from = 0;
    for (;;) {
      const m = new RegExp(`\\s${n + 1}[.)]\\s+(?=[^\\d\\s])`).exec(p.slice(from));
      if (!m) break;
      out.push(p.slice(from, from + m.index));
      from += m.index + 1;
      n++;
    }
    out.push(p.slice(from));
    return out;
  });
  return parts;
}

const NEXT_AMOUNT = new RegExp(`[a-z)]\\s+(?:und |and |ve )?(?=${NUMBER}\\s*(?:${UNIT})(?![a-z])\\s+[a-z]{2})`, 'g');
/** "400 g kıyma 1 kuru soğan", "3 tbsp oil and a pinch of oregano": the second one counted, or measured by hand. */
const NEXT_COUNT =
  /[a-z)]\s+(?:und |and |ve )?(?=(?:[1-9]|1[0-2]|½) (?!cm|mm|inch|min|er |ser )[a-z]{3,}(?: [a-z]+){0,3}$)/g;
const NEXT_PINCH =
  /[a-z)]\s+(?:und|and|ve|plus)\s+(?=(?:an?|eine?|einen|1|bir)\s+(?:(?:good|small|big|generous|kleine|grose|guter|guten)\s+)?(?:pinch|handful|splash|dash|drizzle|squeeze|knob|prise|handvoll|schuss|spritzer|tutam|avuc|cimdik|fiske)(?![a-z]))/g;
const NOT_NEXT =
  /(?:^|[^a-z])(?:in|into|to|of|with|for|from|per|each|about|von|vom|mit|aus|fur|je|auf|ca|etwa|type?|tip|nr|no|x|plus|minus|arti|eksi)\s+(?:und |and |ve )?$/;
/** "2 adet yumurta 1 su bardağı un": two ingredients with nothing between them. */
function twoAmounts(text: string): string[] | null {
  const f = fold(text).replace(/\([^)]*\)/g, (x) => '('.repeat(x.length));
  const lead = leadingAmount(f);
  if (!lead) return null;
  const next = (pattern: RegExp) => {
    pattern.lastIndex = lead.end;
    return pattern.exec(f);
  };
  const counted = next(NEXT_COUNT);
  const m =
    next(NEXT_AMOUNT) ??
    next(NEXT_PINCH) ??
    (counted && FOOD_WORD.test(f.slice(counted.index + counted[0].length)) ? counted : null);
  if (m && NOT_NEXT.test(f.slice(0, m.index + m[0].length))) return null;
  if (
    !m ||
    !/[a-z]{2}/.test(f.slice(lead.end, m.index + 1)) ||
    /(?:\+|=|\bca|\bor|oder|veya|ya ?da|\/)\s*$/.test(f.slice(0, m.index + m[0].length))
  )
    return null;
  const at = m.index + m[0].length;
  return [text.slice(0, m.index + 1).trim(), text.slice(at).trim()];
}

const ENDS_WITH_TWO =
  /^(.+?)\s+(?:and|und|ve|&)\s+((?:(?:some|etwas|biraz|black|freshly ground|schwarzer|frischer|a (?:good |small )?(?:pinch|splash|dash) of|eine prise|bir tutam)\s+)*(?:salt|pepper|salz|pfeffer|tuz|karabiber|(?:olive )?oil|öl|olivenöl|yağ|zeytinyağı|water|wasser|su|parsley|petersilie|maydanoz|basil|basilikum|cilantro|koriander|dill|dereotu|oregano|chives|schnittlauch|herbs|kräuter|ice|eis|sugar|zucker|şeker|butter))$/iu;
const SAYS_MORE =
  /^(?:(?:each|apiece|(?:in )?total|per|pro|je|jeweils|insgesamt|davon|for|fur|zum|zur|aus|abtropfgewicht)(?![a-z])|[a-z]+ed$)/;
/** "4 salmon fillets, 6 oz each", "1 cup mashed bananas, about 3 bananas": the second amount says more about the first. */
function isSameThing(first: string, second: string): boolean {
  const f = fold(second);
  const thing = f.slice(leadingAmount(f)?.end ?? 0).trim();
  const isAbout = /^(?:about|approx|around|roughly|ca|circa|etwa|yaklasik)(?![a-z])/.test(f);
  return SAYS_MORE.test(thing) || (isAbout && fold(first).endsWith(thing.split(' ').pop()!));
}
/** "400g Mehl, 250-280ml, Salz, 10g Hefe" -> its items; null when the commas do something else. */
export function commaItems(text: string, afterHeading: boolean): string[] | null {
  const items: string[] = [];
  let depth = 0,
    from = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    const decimal = c === ',' && /\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '');
    if (i === text.length || (depth === 0 && (c === ',' || c === ';') && !decimal)) {
      items.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  const real = items.map((x) => x.replace(/^(?:and|und|ve)\s+/i, '').replace(/[.\s]+$/, '')).filter(Boolean);
  if (
    real.length === 2 &&
    !isSameThing(real[0]!, real[1]!) &&
    real.every((x) => {
      const a = leadingAmount(fold(x));
      return a && /[a-z]{2}/.test(fold(x).slice(a.end));
    })
  )
    return real;
  if (real.length === 1) return twoAmounts(text);
  // "…, 1 cup cream and salt": the last two, joined by a word.
  const last = ENDS_WITH_TWO.exec(real[real.length - 1]!);
  if (last && real.length >= 3 && leadingAmount(fold(last[1]!)) && /\p{L}{3}/u.test(last[1]!))
    real.splice(-1, 1, last[1]!, last[2]!);
  if (real.length < 3 || real.some((x) => wordCount(x) > 9) || tellsToDo(text)) return null;
  // In "1 can chickpeas, 400 g, drained" the 400 g are no ingredient of their own.
  const amounts = real.map(fold).filter((x) => {
    const lead = leadingAmount(x);
    return lead ? /[a-z]{2}/.test(x.slice(lead.end)) : TAIL_AMOUNT.test(x);
  }).length;
  return (amounts >= 2 && amounts >= real.length * 0.4) || (afterHeading && real.every((x) => wordCount(x) <= 6))
    ? real
    : null;
}

/** "Marry me chickpeas, you need 2 cans chickpeas" -> what is said, and where the first ingredient begins. */
function withoutOpening(list: string): [string, string] | null {
  const f = fold(list);
  if (leadingAmount(f)) return null;
  const firstEnd = f.search(/,(?!\d)/);
  for (const m of f.slice(0, firstEnd).matchAll(/\s(?=[\d½⅓⅔¼¾])/g)) {
    const at = m.index + 1,
      lead = leadingAmount(f.slice(at));
    if (!lead || !/[a-z]{2}/.test(f.slice(at + lead.end, firstEnd))) continue;
    const opening = list.slice(0, m.index).trim();
    return wordCount(opening) >= 3 && !commands(opening) ? [opening, list.slice(at)] : null;
  }
  return null;
}
/** "So good! 2 oz rum, 1 oz lime juice, 1 tsp sugar. Shake well" -> what is said, the list, and what is said after it. */
function listInText(part: string, afterHeading: boolean): string[] {
  const sentences = part.split(/(?<=[.!?…])\s+(?=\p{Lu}\p{Ll}*\s|[\d½⅓⅔¼¾])/u);
  for (const [i, sentence] of sentences.entries()) {
    if (!sentence.includes(',')) continue;
    const [opening, list] = withoutOpening(sentence) ?? ['', sentence];
    if ((opening || sentences.length > 1) && (commaItems(list.replace(/[.!]$/, ''), afterHeading)?.length ?? 0) >= 3)
      return [
        sentences.slice(0, i).join(' '),
        opening,
        list.replace(/[.!]$/, ''),
        sentences.slice(i + 1).join(' '),
      ].filter(Boolean);
  }
  return [part];
}

/** Gives a heading its own line, unless it closes a short one: "Mercimek Çorbası İçin Gerekli Malzemeler;" stays whole. */
function ownLine(m: string, before: string, heading: string, at: number, whole: string): string {
  const line = whole.slice(whole.lastIndexOf('\n', at + before.length - 1) + 1, at + before.length);
  const rest = /^[^\n]*/.exec(whole.slice(at + m.length))![0];
  return !rest.trim() && line.trim() && wordCount(line) <= 6 ? m : `${before}\n${heading}\n`;
}

const COUNTER = /^\s*(\d{1,2})\s?([-–.:)])(\s*)(?=(\d+))/;
/** "1- 500 ml süt", "2- 90 gr şeker", "3- 1 kg un": a list that counts its lines. "1-2 yumurta", "2-3 kaşık un" are amounts. */
function withoutCounters(lines: string[]): string[] {
  const out = [...lines];
  for (let i = 0; i < lines.length; ) {
    const run: { at: number; range: boolean }[] = [];
    for (let j = i; j < lines.length && run.length < 60; j++) {
      const m = COUNTER.exec(lines[j]!);
      if (!m || Number(m[1]) !== run.length + 1) {
        // An empty line, a name of a part or an ingredient without an amount: the counting goes on behind it.
        if (
          run.length &&
          (!lines[j]!.trim() || Number(/^\s*(\d{1,2})\s?[-–.:)]/.exec(lines[j]!)?.[1]) === run.length + 1)
        ) {
          if (lines[j]!.trim()) run.push({ at: -1, range: false });
          continue;
        }
        break;
      }
      const [from, to] = [Number(m[1]), Number(m[4])];
      run.push({ at: j, range: !m[3] && to > from && to <= from * 3 });
    }
    const counted = run.filter((x) => x.at >= 0);
    if (counted.length >= 3 && counted.filter((x) => x.range).length * 2 < counted.length)
      for (const x of counted) out[x.at] = lines[x.at]!.replace(COUNTER, '');
    i = counted.length ? counted[counted.length - 1]!.at + 1 : i + 1;
  }
  return out;
}

/** A line of the method that the next one goes on with: "Lauch in der", "Butter andünsten, mit", "Sahne ablöschen." */
const GOES_ON_BELOW =
  /(?:,|(?:^|[^a-z])(?:und|oder|mit|in|im|auf|bei|zu|zum|zur|der|die|das|den|dem|ein|eine|einen|einem|einer|and|or|with|the|an?|to|of|for|into|until|ve|ile|bir|veya|icin))$/;
/** Joins the lines of a method that was cut at the edge of a narrow window. */
function unwrap(lines: Line[]): Line[] {
  const heading = lines.findIndex((l) => H_STEPS.test(plain(l.f)) && wordCount(l.text) <= 6 && !leadingAmount(l.f));
  if (heading < 0) return lines;
  const below = lines.slice(heading + 1);
  // In a text without capitals a small letter says nothing.
  const small = below.filter((l) => /^\p{Ll}/u.test(l.text)).length;
  const width = below.reduce((most, l) => Math.max(most, l.text.length), 0);
  const out = lines.slice(0, heading + 1);
  for (const [i, l] of below.entries()) {
    const last = i ? out[out.length - 1]! : null;
    if (
      last &&
      !l.blankBefore &&
      !l.bullet &&
      l.number === null &&
      !l.noise &&
      !last.noise &&
      !/[.!?:;)]$/.test(last.text) &&
      wordCount(last.text) >= 2 &&
      last.text.length < 1500 &&
      (GOES_ON_BELOW.test(last.f) ||
        // A line that is much shorter than the others was ended by its writer.
        (/^\p{Ll}/u.test(l.text) &&
          !leadingAmount(l.f) &&
          (/^(?:und|and|ve)(?![a-z])/.test(l.f) ||
            (small < below.length * 0.7 && below[i - 1]!.text.length >= width * 0.6))))
    ) {
      const text = `${last.text} ${l.text}`;
      out[out.length - 1] = { ...last, text, f: fold(text), colon: l.colon };
    } else out.push(l);
  }
  return out;
}

export function toLines(text: string): Line[] {
  const out: Line[] = [];
  let blank = false;
  let cleaned = clean(text).replace(INLINE_HEADING, ownLine).replace(INLINE_LABEL, '$1\n$2');
  // "+ Soğuk su", "+ Türk kahvesi": plus signs for bullets.
  if ((cleaned.match(/^ ?\+ +\S/gm)?.length ?? 0) >= 3) cleaned = cleaned.replace(/^ ?\+ +/gm, '• ');
  for (const rawLine of withoutCounters(cleaned.split('\n'))) {
    if (!rawLine.replace(/[.\-_=~*•\s]/g, '')) {
      blank = true;
      continue;
    }
    for (const part of splitRaw(rawLine)) {
      const listed = !!out.length && out[out.length - 1]!.colon && H_INGREDIENTS.test(plain(out[out.length - 1]!.f));
      for (const x of runTogether(part) ?? listInText(part, listed)) {
        const l = toLine(x, blank);
        if (l) {
          out.push(l);
          blank = false;
        }
      }
    }
  }
  // An empty line after every line says nothing about where a part begins.
  if (out.filter((l) => l.blankBefore).length > out.length * 0.6) for (const l of out) l.blankBefore = false;
  return unwrap(out);
}

// ---------------------------------------------------------------- what is a line?

export type Kind =
  | 'ingredients'
  | 'steps'
  | 'recipe'
  | 'other'
  | 'component'
  | 'noise'
  | 'promo'
  | 'size'
  | 'time'
  | 'food'
  | 'do'
  | 'name'
  | 'chat';

/** In some lists, but nothing to eat. */
const TOOL =
  /^(?:(?:electric|hand|stand|large|small|mixing|silikon|elektrischer|grose|kleine)\s+(?:or\s+\w+\s+)?)*(?:bowls?|mixer|whisk|spatula|rolling pin|toothpick or pin|pin|piping bags?|baking (?:sheet|paper|tray|dish)|parchment(?: paper)?|sieve|schussel|ruhrgerat|handmixer|schneebesen|springform|backpapier|backblech|spritzbeutel|nudelholz|kase|mikser|cirpici|tepsi|yagli kagit|pisirme kagidi|merdane|spatula|firin kagidi)$/;
const LABEL =
  /^(?:garnish(?:es)?|garnitur|optional|topping|dekoration|deko|susleme icin|uzeri icin|spices|gewurze|baharatlar)\s*:\s*\S/;

/** "Zum Bestreichen: 1 Eigelb", "Für die Form: Butter", "To serve: rice", "Üzeri için: susam" */
const NAMES_ITS_USE =
  /^(?:(?:for|fur|furs|zum|zur) (?:the |den |die |das |eine? )?[a-z]+(?: [a-z]+)?|to serve|to garnish|[a-z ]{3,24} icin)\s*:\s*(?=\S)/;
const SEE_ELSEWHERE = /(?:^|[^a-z])(?:siehe|see (?:above|below)|as above|wie oben|yukarida|asagida)/;

const WISH =
  /^(?:guten appetit|(?:simdiden )?afiyet(?:ler)? olsun|enjoy(?: it)?|bon appetit|lass(?:t)? es (?:dir|euch) schmecken|viel spas(?: beim \w+)?|elinize saglik)$/;
/** "Würstchen nicht vergessen!": names an ingredient, not a step. */
const REMINDER = /(?:^|[^a-z])(?:nicht vergessen|(?:don'?t|do not) forget|unutma(?:yin|yiniz|yalim)?)(?![a-z])/;
/** "Easy Tomato Soup, Quick Tomato Soup, Best Tomato Soup": words for a search engine. */
function repeatsItself(f: string): boolean {
  const items = f.split(/[,|]/);
  if (items.length < 5 || items.some((x) => wordCount(x) > 6)) return false;
  // "1 cup sugar, 1 cup milk, 1 cup oil": a measure may return as often as it likes.
  if (items.filter((x) => leadingAmount(x.trim())).length * 2 >= items.length) return false;
  const seen = new Map<string, number>();
  for (const it of items)
    for (const w of new Set(it.split(/[^a-z]+/).filter((x) => x.length > 3))) seen.set(w, (seen.get(w) ?? 0) + 1);
  return [...seen.values()].some((n) => n >= Math.max(3, items.length * 0.5));
}
/** "Apples (diced), pears, plums (dried)": names only, however many. */
function listOfNames(text: string): boolean {
  const items = text
    .replace(/\([^)]*\)/g, '')
    .split(/,|\s(?:und|and|ve|or|oder)\s/)
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    items.length >= 3 &&
    items.length <= 15 &&
    items.every((x) => wordCount(x) <= 4) &&
    !SENTENCE.test(fold(text)) &&
    !/[!?:]/.test(text)
  );
}

/** How much went in, said with a verb: "su koydum", "yumurta kullandım". */
const USED =
  /\s+(?:koydum|kulland[ıi]m|kulland[ıi]k|ekledim|ald[ıi]m|koyuyorum|kullan[ıi]yorum|gerekli olacakt[ıi]r|yeterli(?: olur)?)(?=\s*[.!,]?(?:\s|$))/giu;
/** "Onion - finely chopped": the name, a dash, and how it goes in. */
export function describes(text: string): boolean {
  const at = text.search(/\s[-–—]\s/);
  return at > 0 && wordCount(text.slice(0, at)) <= 6 && !commands(text.slice(0, at)) && wordCount(text) <= 16;
}
/** What an amount is for, in front of it. */
const PURPOSE = new RegExp(
  `^(?:[^\\d:]{3,40}? icin|(?:fur|for) (?:den |die |das |the )?[a-z -]{3,25})\\s*:?\\s+(?=${NUMBER}\\s*(?:${UNIT})(?![a-z]))`,
);

/** A step without the wish or the advertisement that closes its paragraph. */
export function withoutTail(text: string): string {
  const parts = text.split(/(?<=[.!?)])\s+/);
  while (parts.length > 1) {
    const last = fold(parts[parts.length - 1]!);
    // "Speichern und nachmachen!" gives two orders as well, but no cook follows them.
    if (!(PROMO.test(last) || WISH.test(plain(last))) || (commands(last) > 1 && wordCount(last) > 4)) break;
    parts.pop();
  }
  return parts.join(' ').replace(new RegExp(`(?:\\s|${PICTURE})+$`, 'u'), '');
}

export function classify(l: Line): Kind {
  const p = plain(l.f),
    words = wordCount(l.text);
  const label = PURPOSE.exec(l.f);
  if (label && !commands(l.text.slice(0, label[0].length))) {
    l.text = l.text.slice(label[0].length);
    l.f = fold(l.text);
  }
  if (l.noise || !p || WISH.test(p) || (repeatsItself(l.f) && commands(l.text) < 2)) return 'noise';
  if ((CUP_SIZE.test(l.f) && !(words > 10 && commands(l.text))) || PAN.test(l.f)) return 'size';
  const lead = leadingAmount(l.f);
  if (lead) {
    l.text = l.text.replace(USED, ' ').trim();
    l.f = fold(l.text);
  }
  const orders = commands(l.text);
  // "Karnıyarık için gerekli malzemeler nelerdir?"
  if (words <= 12 && !lead && /(?:^| )malzemeler(?:i)? neler(?:dir)?$/.test(p)) return 'ingredients';
  if (words <= 9 && !/[.!?]$/.test(l.text) && !lead && !PROMO.test(l.f)) {
    if (H_INGREDIENTS.test(p) && (!orders || l.colon)) return 'ingredients';
    if (H_STEPS.test(p) && words <= 6) return 'steps';
    if (H_RECIPE.test(p)) return 'recipe';
    if (H_OTHER.test(p) && (l.colon || words <= 3)) return 'other';
    if (PART.test(p) || /^[a-z]{4,}(?:teig|boden|fullung|belag|streusel|glasur|guss|gus|topping|creme|sose)$/.test(p))
      return 'component';
    if (
      words <= 7 &&
      !TAIL_AMOUNT.test(l.f) &&
      !/(?:tarifi|rezept|recipe)\s*[:;]?$/.test(l.f) &&
      !NAMES_ITS_USE.test(l.f) &&
      !USE_AND_FOOD.test(p) &&
      // "Sos için" stands above the sauce; "tuz, haşlama suyu için" is salt, and "un tezgah için" flour.
      (l.colon ||
        (TR_FOR.test(p) && !/,\s*\S/.test(l.f) && !KERNEL.test(p) && !isThingForUse(p.split(' ').slice(0, -1))) ||
        (EN_DE_FOR.test(p) && !orders))
    )
      return 'component';
    if (USE_AND_FOOD.test(p) && !orders) return 'food';
  }
  // "Zum Bestreichen: 1 Eigelb", "For serving: lemon wedges": what goes in, and what it is for.
  if (
    NAMES_ITS_USE.test(l.f) &&
    words <= 16 &&
    !SEE_ELSEWHERE.test(l.f) &&
    !commands(l.text.slice(l.text.indexOf(':')))
  )
    return 'food';
  if (l.colon && PROMO.test(l.f) && !lead && words <= 12) return 'other';
  if (LABEL.test(l.f) && words <= 16) return 'food';
  const people =
    !lead &&
    (!orders || words <= 5) &&
    !DIVIDES.test(l.f) &&
    (PEOPLE.some((x) => x.test(l.f)) || PEOPLE_WORD.test(l.f));
  if ((TIME_LINE.test(l.f) || people) && words <= 14) return 'time';
  if (lead) {
    const after = l.text.slice(lead.end);
    // "2 zwiebeln", "3 rote paprika": in small letters they look like verbs.
    const isThing =
      !!after.trim() && (wordCount(after) === 1 || (wordCount(after) <= 3 && FOOD_WORD.test(fold(after))));
    if (commands(after) && !isThing && !(lead.unit && words <= 5)) return 'do';
    return (words <= (lead.unit ? 24 : 12) || l.text.includes('(')) && (/\p{L}/u.test(after) || lead.unit)
      ? 'food'
      : 'chat';
  }
  if (words <= 12 && TAIL_AMOUNT.test(l.f) && !orders) return 'food';
  if (PROMO.test(l.f) && (orders === 0 || (orders <= 2 && l.number === null && PROMO.test(fold(withoutTail(l.text))))))
    return 'promo';
  if (words <= 6 && REMINDER.test(l.f)) return 'chat';
  if (orders || (OVEN.test(l.f) && DURATION.test(l.f) && words <= 20)) return 'do';
  if (TOOL.test(p)) return 'size';
  if (LEAD_UNIT.test(l.f) && words <= 8) return 'food';
  if (((words <= 7 && !/[!?]$/.test(l.text)) || listOfNames(l.text)) && !/[@#]/.test(l.text)) return 'name';
  return 'chat';
}

const LANG_FOOD: Readonly<Record<Lang, RegExp>> = {
  tr: /(?:^|[^a-z])(?:un|sut|seker|toz seker|yumurta(?:si)?|tuz|yag|yagi|siviyag|tereyagi|kasigi|bardagi|adet|paket|biber|sogan|sarimsak|maya|vanilya|vanilin|peynir[i]?|su)(?![a-z])/,
  de: /(?:^|[^a-z])(?:mehl|zucker|eier|ei|milch|salz|wasser|butter|ol|el|tl|prise|pck|packchen|zwiebeln?|knoblauch|hefe|kase|quark|sahne)(?![a-z])/,
  en: /(?:^|[^a-z])(?:flour|sugar|eggs?|milk|salt|water|oil|cups?|tbsp|tsp|teaspoons?|tablespoons?|pinch|onions?|garlic|yeast|cheese|cream|pepper)(?![a-z])/,
};
export const FOOD_WORD =
  /(?:^|[^a-z])(?:domates|salatalik|havuc|patates|patlican|kabak|elma|muz|portakal|cilek|ispanak|karotten?|mohren?|tomaten?|paprika|gurken?|zucchini|auberginen?|apfel|birnen?|bananen?|erdbeeren?|spinat|lauch|pilze?|carrots?|tomato(?:es)?|peppers?|cucumbers?|courgettes?|aubergines?|eggplants?|apples?|pears?|bananas?|mango(?:es|s)?|oranges?|lemons?|limes?|strawberr(?:y|ies)|spinach|leeks?|mushrooms?|avocados?|su|sut|un|yag|yagi|tuz|seker|yumurta|sogan|sogani|biber|tavuk|kahve|limon|hamur|mehl|zucker|eier?|milch|salz|wasser|butter|zwiebeln?|kartoffeln?|teig|flour|sugar|eggs?|milk|salt|water|oil|onions?|garlic|chicken|potato(?:es)?|rice|pasta|butter|cream)[a-z]{0,3}(?![a-z])/;
/** Talk about cooking, not instructions. */
export const CHATTY = /(?:^|[^a-z])(?:i|i'm|i've|my|ich|mein|meine|bence|bana)(?![a-z])/;
/** The one language whose food words a line uses; null when none or several. */
export function foodLang(f: string): Lang | null {
  const hits = (['tr', 'de', 'en'] as const).filter((l) => LANG_FOOD[l].test(f));
  return hits.length === 1 ? hits[0]! : null;
}

// ---------------------------------------------------------------- servings and time

const PEOPLE = [
  /(?:serves|servings?|yields?|makes|portionen|porsiyon|kisi sayisi|ergibt|reicht fur|fur|for)\s*(?:about|approx\.?|ca\.?|etwa|:|-|~|\s)*(\d{1,3})(?:\s*(?:-|to|bis)\s*\d{1,3})?\s*(?:servings?|people|persons?|portions?|personen|portionen|leute|glaser|glas|tassen|stuck|canapes|muffins|cookies|kekse|brotchen|kisi)(?![a-z])/,
  /(?:serves|servings?|yields?|portionen|porsiyon|kisi sayisi)\s*(?:about|approx\.?|ca\.?|:|-|~|\s)*(\d{1,3})(?![\d.,]*\s*(?:g|ml|min|cup|°))/,
  /(\d{1,3})(?:\s*(?:-|to|bis|ila)\s*\d{1,3})?\s*(?:kisilik|porsiyon|portionen|portions|servings|personen|people|kisi(?![a-z])|tabak|canapes)/,
  /\(\s*(\d{1,3})\s*(?:adet|stuck|pieces|dilim)\s*\)/,
];
const COUNT_WORDS: Readonly<Record<string, number>> = {
  two: 2,
  three: 3,
  four: 4,
  six: 6,
  eight: 8,
  zwei: 2,
  drei: 3,
  vier: 4,
  sechs: 6,
  acht: 8,
  iki: 2,
  uc: 3,
  dort: 4,
  alti: 6,
  sekiz: 8,
};
const PEOPLE_WORD =
  /(?:^|[^a-z])(two|three|four|six|eight|zwei|drei|vier|sechs|acht|iki|uc|dort|alti|sekiz)\s+(?:hungry\s+)?(?:servings|people|persons|portions|personen|portionen|kisilik|porsiyon)(?![a-z])/;
const MIN = '(?:min(?:ute[sn]?|uten)?|mins?|dk|dakika(?:da)?|std|stunden?|h|hours?|hrs?|saat(?:te)?)(?![a-z])';
const TOTAL = '(?:total(?: time)?|gesamtzeit|gesamt|toplam(?: sure)?)';
const PARTIAL =
  '(?:prep(?:aration)?(?: time)?|hazirlama(?: suresi)?|hazirlik(?: suresi)?|hazirlanma(?: suresi)?|vorbereitung(?:szeit)?|zubereitungszeit|arbeitszeit|cook(?:ing)?(?: time)?|bak(?:e|ing) time|pisirme(?: suresi)?|pisme(?: suresi)?|backzeit|kochzeit|garzeit)';
/** "45 Min.", "1½ hours", "1 Std. 30 Min.", "2 hours 15" */
const TIME = `(?:\\d+(?:[.,]\\d+|\\s*½|\\s+1/2)?|½|1/2)(?:\\s*(?:-|to|bis)\\s*\\d+)?\\s*${MIN}(?:\\.?(?: (?:hours?|hrs?|h|stunden?|stdn?|saat))?\\.?,? ?(?:und |and |ve )?\\d{1,2}(?: ?(?:min|dk|dakika)|(?![\\d.,:/%]| ?[a-z])))?`;
const LABELLED = `\\s*[:=~-]?\\s*(?:ca\\.?|etwa|about|approx\\.?|yaklasik|~|\\s)*(${TIME})`;
const TIME_LINE = new RegExp(`^(?:${TOTAL}|${PARTIAL})${LABELLED}`);
const TOTAL_TIME = new RegExp(`(?:^|[^a-z])${TOTAL}${LABELLED}`);
const PARTIAL_TIMES = new RegExp(`(?:^|[^a-z])${PARTIAL}${LABELLED}`, 'g');
const TIMES_AFTER = new RegExp(
  `(\\d+\\s*${MIN})\\s*(?:arbeit|vorbereitung|zubereitung|backzeit|backen|kochzeit|prep|hazirlik|pisirme)(?![a-z])`,
  'g',
);
const READY = new RegExp(
  `(?:in|fertig in)\\s+(?:nur|only|just|under|unter|weniger als|less than|\\s)*(\\d+\\s*${MIN})(?:.{0,20}(?:fertig|bereit|ready|table))|(?:ready|done|on the table|comes together|come together|made) in\\s+(?:only|just|under|less than|about|\\s)*(\\d+\\s*${MIN})|(\\d+\\s*${MIN})\\s*(?:hazir|fertig|.{4,50}(?:yapabilir|hazirlayabilir))`,
);

/** Which part of the time belongs to the stove; the rest is preparation. */
const AT_THE_STOVE = /cook|bak|back|pis|koch|gar/;

/** The time a recipe takes, and how much of it is preparation, as far as the text tells them apart. */
export function readTime(labels: string, talk: string): { minutes: number; prep: number } | null {
  let sum = 0,
    prep = 0;
  const said = new Set<string>(); // some texts say it twice
  const add = (m: RegExpMatchArray) => {
    const once = m[0].replace(/[^a-z0-9]+/g, '');
    if (!said.has(once)) {
      said.add(once);
      const minutes = minutesIn(m[1]!) ?? 0;
      sum += minutes;
      if (!AT_THE_STOVE.test(m[0])) prep += minutes;
    }
  };
  for (const m of labels.matchAll(PARTIAL_TIMES)) add(m);
  if (!sum) for (const m of talk.matchAll(TIMES_AFTER)) add(m);
  // Only one of the two is named: then nothing is known about the other.
  if (prep === sum) prep = 0;
  const total = TOTAL_TIME.exec(labels);
  if (total) sum = minutesIn(total[1]!) ?? 0;
  if (sum) return { minutes: sum, prep: prep < sum ? prep : 0 };
  const r = READY.exec(talk);
  const ready = r && minutesIn((r[1] ?? r[2] ?? r[3])!);
  return ready ? { minutes: ready, prep: 0 } : null;
}
/** "Mehl in drei Portionen unterheben", "4 porsiyona ayırın": how the dough is shared out, not how many eat. */
const DIVIDES =
  /(?:^|[^a-z])(?:in|into) (?:about |etwa |ca\.? )?(?:\d{1,2}|two|three|four|six|eight|zwei|drei|vier|sechs|acht)(?: [a-z]+){0,2} ?(?:portion|servings?)|porsiyon(?:a|lara)(?![a-z])/;
export function readServings(all: readonly Line[]): number | null {
  const lines = all.filter((l) => !DIVIDES.test(l.f));
  for (const p of PEOPLE)
    for (const l of lines) {
      const m = p.exec(l.f),
        n = m ? Number(m[1]) : 0;
      if (n > 0 && n <= 100) return n;
    }
  for (const l of lines) {
    const m = PEOPLE_WORD.exec(l.f);
    if (m) return COUNT_WORDS[m[1]!]!;
  }
  return null;
}
