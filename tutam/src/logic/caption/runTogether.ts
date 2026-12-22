/**
 * Lists that have lost their line breaks: "500 g Mehl 250 ml Milch 1 TL Salz 2 Eier". Some apps drop
 * the breaks of a caption, and so do many forums and copied pages. The next amount shows where the next
 * ingredient begins.
 */

import { commands, fold, leadingAmount, wordCount } from './words';

/** Where an amount may begin: a digit, or a number written as a word in front of a unit. */
const NUMBER_AHEAD =
  /(?<!\S)(?:[\d½⅓⅔¼¾]|(?:yarim|ceyrek|bir|iki|uc|dort|bes|alti|yedi|sekiz|eine?n?|zwei|drei|vier|funf|sechs|halbe[rs]?|an?|one|two|three|four|five|six|half) )/g;
/** In front of an amount that belongs to the ingredient before it: "½ cube of yeast or 1 packet dried", "about 3 bananas". */
const BELONGS_BEFORE =
  /(?:[+=/~x&-]|(?:^|[^a-z])(?:in|into|to|of|with|for|from|per|each|about|von|vom|mit|aus|fur|je|auf|a|ca\.?|etwa|type?|typ|tip|nr\.?|no\.?|plus|minus|arti|eksi|or|oder|veya|ya da|yada|bzw\.?|und|and|ve|bis|ila|yaklasik|zu))\s*$/;
/** "500 g bal 250 TL, 1 kg ceviz 400 TL": a shop, and not teaspoons. */
const PRICE = /(?:^|\s)\d{2,}(?:[.,]\d+)? ?(?:tl|try|lira|euro?)(?![a-z])|[₺€$£]/;
/** What a body gets out of it, and no longer what goes in. */
const NUTRITION =
  /(?:^|[\s(])(?:nahrwert[a-z]*|brennwert|makro[a-z]*|macros?|besin deger[a-z]*|nutrition[a-z]*|\d+ ?(?:kcal|kalori|cal|kj)[a-z]*|(?:kcal|kalorien|calories|kalori)(?![a-z]))/;
const NUTRIENT = /^\s*(?:protein|eiweis|kohlenhydrat|carb|karbonhidrat)[a-z]*(?![a-z])/;
/** "… Backpulver Für die Füllung:", "… Salz Belag:": the next part of the list, behind the last item of this one. */
const NEXT_PART = /\s((?:(?:Für|For|Zum|Zur|FÜR|FOR)\s[^:;]{2,30}|\p{Lu}[\p{L}-]{2,20})[:;])\s*$/u;
/** A new item without an amount among names written small: "… domates salçası Tuz, karabiber". */
const CAPITAL_INSIDE = /(?<=\p{Ll}{2}\)?\s+|\)\s+)\p{Lu}\p{Ll}/u;
/** Behind these, a capital letter goes on with the same thing: "Sahne oder Milch". */
const GOES_ON = /(?:oder|or|veya|und|and|ve|mit|with|,)\s*$/i;

interface Amount {
  at: number;
  /** Where the amount ends and the name begins. */
  end: number;
  unit: boolean;
}

/** Every place where an amount begins; `f` has brackets blanked out. */
function amountsIn(f: string): Amount[] {
  const out: Amount[] = [];
  for (const m of f.matchAll(NUMBER_AHEAD)) {
    const at = m.index,
      before = out[out.length - 1];
    if (before && at < before.end) continue;
    const piece = f.slice(at, at + 90),
      lead = leadingAmount(piece);
    if (!lead || BELONGS_BEFORE.test(f.slice(Math.max(0, at - 14), at))) continue;
    // "Mehl 405", "Dinkelmehl 630": the kind of flour. So many pieces of something nobody counts.
    if (!lead.unit && (parseInt(piece, 10) > 40 || !/^\s*(?:[a-z]{3}|ei(?![a-z]))/.test(piece.slice(lead.end))))
      continue;
    // "1 Dose 400 g Tomaten": the first amount has no name yet, so the second says more about it.
    if (before && !/[a-z]{2}/.test(f.slice(before.end, at))) {
      before.end = at + lead.end;
      before.unit ||= lead.unit;
    } else out.push({ at, end: at + lead.end, unit: lead.unit });
  }
  return out;
}

/** In Turkish even a second word with a capital letter is the next item; in English it may be "2 ripe Hass avocados". */
const TURKISH_UNIT = /(?:kasig|bardag|fincan|adet|tane|demet|paket|tutam)/;

const isItem = (text: string) => wordCount(text.replace(/\([^)]*\)/g, ' ')) <= 12 && commands(text) === 0;

/** Where an ingredient ends and talk begins: "1 TL Salz Den Teig kneten …", "1 tsp salt. Mix …". Or `to`. */
function endOfItem(text: string, from: number, to: number): number {
  const rest = text.slice(from, Math.min(to, from + 400));
  const sentence = /[\p{Ll})]{2}[.!?]\s+(?=\p{Lu})/u.exec(rest);
  const limit = sentence ? sentence.index + sentence[0].length : rest.length;
  let words = 0;
  for (const m of rest.slice(0, limit).matchAll(/\S+/g)) {
    if (words++ > 14) break;
    if (words > 1 && /^\p{Lu}/u.test(m[0]) && !GOES_ON.test(rest.slice(0, m.index)) && commands(rest.slice(m.index)))
      return from + m.index;
  }
  return sentence ? from + limit : to;
}

/** "Sos: 1 su bardağı süt …" -> "Sos:" and the rest. */
const label = (text: string): string[] => {
  const m = /^([^:;]{2,40}[:;])\s+(\S.*)$/s.exec(text);
  return m && wordCount(m[1]!) <= 5 ? [m[1]!, m[2]!] : [text];
};

/**
 * The lines of a text with such a list in it, and what stands before and behind the list; null when there
 * is none. Three amounts at least, most of them right behind the name before, and nothing to do among them.
 */
export function runTogether(whole: string): string[] | null {
  if ((whole.match(/\d/g)?.length ?? 0) < 2) return null;
  const folded = fold(whole);
  if (PRICE.test(folded)) return null;
  const nutrition = folded.search(NUTRITION);
  const text = nutrition > 0 ? whole.slice(0, nutrition).trimEnd() : whole;
  const f = folded.slice(0, text.length).replace(/\([^)]*\)/g, (x) => '('.repeat(x.length));
  const amounts = amountsIn(f);
  if (amounts.length < 3) return null;

  const out: string[] = [];
  const isTurkish = TURKISH_UNIT.test(f);
  let done = 0,
    lists = 0;
  const isGlued = (a: Amount) => /[a-z.(]\s+$/.test(f.slice(Math.max(0, a.at - 6), a.at));
  const take = (list: readonly Amount[], ends: readonly number[]) => {
    const glued = list.slice(1).filter(isGlued).length;
    if (list.length < 3 || glued < 2 || glued < (list.length - 1) * 0.6) return;
    if (list.filter((a) => a.unit).length < 2 || list.filter((a) => NUTRIENT.test(f.slice(a.end))).length >= 2) return;
    lists++;
    const opening = text.slice(done, list[0]!.at).trim();
    const last = list[list.length - 1]!;
    done = ends[ends.length - 1]!;
    if (opening && wordCount(opening) <= 4 && !/[a-z]{2}/.test(f.slice(last.end, done))) {
      // "Mehl 500 g Zucker 200 g Butter 100 g": the amounts stand behind the names.
      const start = list[0]!.at - opening.length - 1;
      out.push(...list.map((a, i) => text.slice(i ? list[i - 1]!.end : Math.max(0, start), a.end)));
      return;
    }
    out.push(...label(opening));
    const small = list.filter((a) => /^\s*\p{Ll}/u.test(text.slice(a.end, a.end + 9))).length >= list.length * 0.75;
    list.forEach((a, i) => {
      let item = text.slice(a.at, ends[i]);
      const part = NEXT_PART.exec(item);
      if (part) item = item.slice(0, part.index);
      const name = a.end - a.at,
        at = small ? item.slice(name).search(CAPITAL_INSIDE) : -1;
      const before = item.slice(0, name + at);
      if (at > 2 && !GOES_ON.test(before) && (isTurkish || wordCount(item.slice(name, name + at)) > 1))
        out.push(before, item.slice(name + at));
      else out.push(item);
      if (part) out.push(part[1]!);
    });
  };

  let from = 0;
  const ends: number[] = [];
  amounts.forEach((a, i) => {
    const next = amounts[i + 1]?.at ?? text.length;
    const isWhole = i + 1 < amounts.length && isItem(text.slice(a.at, next));
    const end = isWhole ? next : endOfItem(text, a.end, next);
    if (isWhole || isItem(text.slice(a.at, end))) ends.push(end);
    if (isWhole) return;
    take(amounts.slice(from, from + ends.length), ends);
    from = i + 1;
    ends.length = 0;
  });
  if (!lists) return null;
  return [...out, ...label(text.slice(done).trim()), nutrition > 0 ? whole.slice(nutrition) : '']
    .map((x) => x.replace(/^[\s,;]+|[\s,]+$/g, '').trim())
    .filter((x) => /[\p{L}\d]/u.test(x));
}
