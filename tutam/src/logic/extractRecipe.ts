/**
 * Reading a recipe out of free text — a caption, a video description, a post,
 * a copied page — in English, Turkish and German.
 *
 * Rules only: no network, no model, the same on every phone. The result is a
 * draft for the editor, where the cook checks it before it is saved.
 */

import {
  commands,
  COMPONENT_WORD,
  DURATION,
  EN_DE_FOR,
  ENGLISH_ORDER,
  fold,
  type Lang,
  LEAD_UNIT,
  leadingAmount,
  listenFor,
  namedLikeOrder,
  OVEN,
  PART,
  plain,
  PROMO,
  SENTENCE,
  TAIL_AMOUNT,
  TR_FOR,
  TR_LINKING,
  UNIT,
  wordCount,
} from './caption/words';
import {
  CHATTY,
  classify,
  commaItems,
  describes,
  FOOD_WORD,
  foodLang,
  LINK,
  readServings,
  readTime,
  toLines,
  withoutTail,
} from './caption/lines';
import { findTitle } from './caption/title';

export interface ExtractedRecipe {
  title: string | null;
  servings: number | null;
  /** From beginning to end, as far as the text says. */
  minutes: number | null;
  /** How much of it is preparation; 0 when the text does not tell. */
  prepMinutes: number;
  /** One line per ingredient, as the text gives it, without bullets. */
  ingredients: string[];
  /** One entry per step, without its number. */
  steps: string[];
}

// ---------------------------------------------------------------- the reading itself

/** Words of an ingredient that a step can mention again. */
const SMALL_WORD =
  /^(?:und|oder|mit|nach|fur|zum|zur|etwas|aus|der|die|das|von|and|with|the|for|any|your|you|some|ile|icin|veya|kadar|bir|adet|taste|geschmack|belieben|optional|frisch\w*|fresh|large|small|buyuk|kucuk|orta|boy)$/;
const ONLY_UNIT = new RegExp(`^${UNIT}$`);
const MEASURE = new RegExp(`(?:^|[^a-z])${UNIT}(?![a-z])`);
const nameWords = (item: string) =>
  fold(item)
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !ONLY_UNIT.test(w) && !SMALL_WORD.test(w));

const SAYS_THE_YIELD = /^(?:das )?(?:ergibt|yields?|makes|reicht fur)(?![a-z])/;
/** "5 quick summer drinks", "3 Rezepte" */
const SEVERAL =
  /(?:^|[^\d.,/])(?:[2-9]|1\d|two|three|four|five|zwei|drei|vier|funf|iki|uc|dort|bes)\s+(?:[a-z-]+\s+){0,3}(?:recipes|cocktails|drinks|rezepte|tarif)(?![a-z])/;
/** Reads a recipe out of a text; null when there is none in it. */
export function extractRecipe(text: string): ExtractedRecipe | null {
  listenFor(text);
  const lines = toLines(text);
  const kinds = lines.map(classify);
  const ingredients: string[] = [];
  const steps: { at: number; text: string; sure: boolean }[] = [],
    early: number[] = [],
    notes: number[] = [];
  let heat = -1,
    over = false,
    gap = false, // over: something else has followed the steps; gap: or the list
    yielded = false;
  let state: 'before' | 'food' | 'steps' | 'between' | 'skip' = 'before';
  let headed = false,
    stepsHeaded = false,
    first = -1,
    amounts = 0,
    prefix = '',
    end = lines.length;
  const langs: Record<Lang, number> = { tr: 0, de: 0, en: 0 };
  const several = lines.slice(0, 6).some((l) => SEVERAL.test(l.f));

  /** Do at least `min` ingredient lines follow? Headings and bare names may stand between them. */
  const foodAhead = (from: number, min: number) => {
    let n = 0;
    for (let i = from; i < lines.length && i < from + 12; i++) {
      const k = kinds[i]!;
      if (k === 'food') {
        if (++n >= min) return true;
      } else if (k !== 'component' && k !== 'name' && k !== 'size') return false;
    }
    return n >= min;
  };
  /** Is this list closed by a heading for the steps? Then a short line in it is an ingredient, whatever it sounds like. */
  const closed = (from: number) => {
    for (let i = from; i < lines.length && i < from + 30; i++) {
      if (kinds[i] === 'steps') return true;
      if (
        kinds[i] === 'ingredients' ||
        kinds[i] === 'noise' ||
        (kinds[i] === 'do' && (lines[i]!.number !== null || wordCount(lines[i]!.text) > 10))
      )
        return false;
    }
    return false;
  };
  /** Between two ingredients, with no empty line on either side. */
  const isBetweenFoods = (i: number) =>
    kinds[i - 1] === 'food' && kinds[i + 1] === 'food' && !lines[i]!.blankBefore && !lines[i + 1]!.blankBefore;
  /** Behind it comes an empty line, the first step, or nothing. */
  const isLast = (i: number) => !lines[i + 1] || lines[i + 1]!.blankBefore || kinds[i + 1] === 'do';
  /** "Salt and freshly ground black pepper to taste": a long line without an amount, in the middle of the list or at its end. */
  const isInside = (i: number) =>
    !lines[i]!.blankBefore &&
    !/[.!:]$/.test(lines[i]!.text) &&
    wordCount(lines[i]!.text) <= 16 &&
    (foodAhead(i + 1, 1) || closed(i + 1) || (!!foodLang(lines[i]!.f) && isLast(i)));
  /** Under a heading: does the list, or the method, go on behind this line? */
  const goesOn = (i: number) => {
    const next = kinds.slice(i + 1).find((k) => k !== 'chat' && !(k === 'name' && state === 'steps'));
    if (state === 'steps') return stepsHeaded && next === 'do';
    return state === 'food' && headed && (next === 'food' || next === 'name');
  };
  /** Bare names from here on: how many before something else comes? */
  const namesFrom = (from: number) => {
    let n = 0;
    while (kinds[from + n] === 'name') n++;
    return n;
  };
  const addFood = (i: number, item: string) => {
    const f = fold(item),
      l = foodLang(f);
    if (l) langs[l]++;
    ingredients.push(item.replace(/[;,]$/, '').trim());
    if (first < 0) first = i;
    if (leadingAmount(f) || TAIL_AMOUNT.test(f)) amounts++;
  };
  /** How many ingredients of the list a line names. */
  const mentioned = (f: string) => {
    const known = new Set(ingredients.flatMap(nameWords).map((w) => w.slice(0, 5)));
    return new Set(
      f
        .split(/[^a-z]+/)
        .map((w) => w.slice(0, 5))
        .filter((w) => w.length >= 3 && known.has(w)),
    ).size;
  };
  const addStep = (i: number, sure: boolean) => {
    steps.push({
      at: i,
      text: (prefix ? `${prefix} ` : '') + withoutTail(lines[i]!.text).replace(/^(?:not|note|notiz)\s*:\s*/i, ''),
      sure,
    });
    prefix = '';
  };
  /** Does the numbering go on right behind this line? */
  const isBetweenNumbers = (i: number) => {
    const before = lines[steps[steps.length - 1]!.at]!.number,
      after = lines[i + 1]?.number ?? null;
    return before !== null && after === before + 1;
  };
  const isPlainSentence = (i: number) => /[\p{L})][.…]$/u.test(lines[i]?.text ?? '');
  /**
   * Without a heading for the method, a sentence between the list and the first order, or among the orders,
   * is a step as well, whatever its verb: "Sear the chicken until golden." No list of verbs is ever complete.
   */
  const isAmongSteps = (i: number) => {
    const l = lines[i]!;
    if (stepsHeaded || over || gap || !isPlainSentence(i) || wordCount(l.text) < 2) return false;
    if (CHATTY.test(l.f) || PROMO.test(l.f) || /[@#]/.test(l.text)) return false;
    const orders = (j: number) =>
      kinds[j] === 'do' ||
      ((kinds[j] === 'chat' || kinds[j] === 'name') && isPlainSentence(j) && kinds[j + 1] === 'do');
    if (state === 'steps') return orders(i + 1) || (!l.blankBefore && kinds[i - 1] === 'do');
    return (
      state === 'food' &&
      l.blankBefore &&
      ingredients.length >= 2 &&
      !ingredients.some((x) => /\.$/.test(x)) &&
      orders(i + 1)
    );
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!,
      k = kinds[i]!;
    const complete = ingredients.length >= 3 && steps.length > 0;

    // The same recipe again in another language: the first one is enough.
    if ((k === 'food' || k === 'name') && ingredients.length >= 4) {
      const main = (['tr', 'de', 'en'] as const).reduce((a, b) => (langs[b] > langs[a] ? b : a));
      const next = lines
        .slice(i, i + 5)
        .map((x) => foodLang(x.f))
        .filter(Boolean);
      if (langs[main] >= 3 && next.length >= 2 && next.every((x) => x !== main)) {
        end = i;
        break;
      }
    }
    // The next recipe: its name stands above another list.
    if (
      several &&
      k === 'name' &&
      l.blankBefore &&
      state === 'food' &&
      amounts >= 2 &&
      !COMPONENT_WORD.test(l.f) &&
      foodAhead(i + 1, 1)
    ) {
      end = i;
      break;
    }
    if (
      complete &&
      state === 'steps' &&
      k === 'name' &&
      !COMPONENT_WORD.test(l.f) &&
      l.number === null &&
      foodAhead(i + 1, 2)
    ) {
      end = i;
      break;
    }

    switch (k) {
      case 'ingredients': {
        if (complete && !(COMPONENT_WORD.test(plain(l.f)) || /malzemeleri$/.test(plain(l.f)))) {
          end = i;
          i = lines.length;
          break;
        }
        // Headings that were part of an advertisement: start again at the real list.
        if ((ingredients.length && !amounts) || (!ingredients.length && steps.length)) {
          ingredients.length = 0;
          steps.length = 0;
          early.length = 0;
          stepsHeaded = false;
          first = i;
        }
        state = 'food';
        headed = true;
        prefix = '';
        if (first < 0) first = i;
        break;
      }
      case 'steps':
        if (complete && stepsHeaded && steps.length > 1 && !l.colon) {
          end = i;
          i = lines.length;
          break;
        }
        state = 'steps';
        stepsHeaded = true;
        prefix = '';
        break;
      case 'recipe':
        if (state === 'before') {
          state = 'between';
          if (namesFrom(i + 1) >= 3 || foodAhead(i + 1, 1)) {
            state = 'food';
            headed = true;
            first = i;
          }
        }
        break;
      case 'other':
        if (ingredients.length || steps.length) state = 'skip';
        break;
      case 'time':
        if (OVEN.test(l.f) && /\d\s*(?:°|º|grad|derece|degree)/.test(l.f)) heat = i;
        break;
      case 'size':
        break;
      case 'noise': {
        // "(Der Teig ist recht fest.)" is a remark, not the end of the list or the method.
        const last = state === 'steps' ? steps.length - 1 : ingredients.length - 1;
        if (/^\(.*\)[.!]?$/.test(l.text) && last >= 0 && !over && goesOn(i)) {
          if (state === 'steps') steps[last]!.text += ` ${l.text}`;
          else ingredients[last] += ` ${l.text}`;
          break;
        }
        if (
          (state === 'food' && ingredients.length >= 3 && !isBetweenFoods(i)) ||
          (state === 'steps' && steps.length && !stepsHeaded)
        )
          state = 'between';
        if (steps.length) over = true;
        if (ingredients.length >= 2 && LINK.test(l.text)) gap = true;
        break;
      }
      case 'component':
        if (
          state === 'steps' &&
          (!foodAhead(i + 1, 1) ||
            (stepsHeaded &&
              (commands(l.text) > 0 ||
                !foodAhead(i + 1, 3) ||
                !(
                  PART.test(plain(l.f)) ||
                  COMPONENT_WORD.test(l.f) ||
                  TR_FOR.test(plain(l.f)) ||
                  EN_DE_FOR.test(plain(l.f))
                ))))
        ) {
          prefix = l.text;
          break;
        }
        if (
          foodAhead(i + 1, state === 'steps' && stepsHeaded ? 2 : 1) ||
          (state === 'food' &&
            (kinds[i + 1] === 'name' || (kinds[i + 1] === 'chat' && lines[i + 1]!.text.split(',').length >= 3))) ||
          (headed && namesFrom(i + 1) >= 2)
        ) {
          state = 'food';
          if (first < 0) first = i;
        }
        break;
      case 'promo':
        if (state === 'food' && ingredients.length >= 3) state = 'between';
        if (steps.length && (l.blankBefore || !stepsHeaded)) over = true;
        if (ingredients.length >= 2) gap = true;
        break;
      case 'food': {
        // "Das ergibt 1 l", "und eine 0,3 l Flasche": what came out, below the method.
        if (steps.length && SAYS_THE_YIELD.test(l.f)) {
          yielded = over = true;
          state = 'between';
          break;
        }
        const items = commaItems(l.text, headed && !ingredients.length && !l.bullet);
        // "3 EASY SUMMER DRINKS" above the first drink is no ingredient.
        if (
          !ingredients.length &&
          !headed &&
          !leadingAmount(l.f)?.unit &&
          !TAIL_AMOUNT.test(l.f) &&
          !l.bullet &&
          !items &&
          kinds[i + 1] === 'name'
        )
          break;
        if (state === 'steps' && stepsHeaded && !(l.blankBefore && !prefix && foodAhead(i, 3))) {
          const last = steps[steps.length - 1];
          if (last && !prefix && kinds[last.at] === 'food' && last.at >= i - 6) last.text += `, ${l.text}`;
          else addStep(i, true);
          if (steps[steps.length - 1]!.at !== i) steps[steps.length - 1]!.at = i;
          break;
        }
        if (state !== 'food') {
          const start = !!items || l.number !== null || foodAhead(i, state === 'skip' || yielded ? 3 : 2);
          if (!start) {
            if (steps.length && state === 'steps') addStep(i, false);
            break;
          }
          if (state === 'before' && i && kinds[i - 1] === 'name' && lines[i - 1]!.bullet && l.bullet && !l.blankBefore)
            addFood(i - 1, lines[i - 1]!.text);
          state = 'food';
        }
        for (const x of items ?? [l.text]) addFood(i, x);
        break;
      }
      case 'do':
        if (
          gap &&
          !stepsHeaded &&
          l.number === null &&
          (CHATTY.test(l.f) || !(mentioned(l.f) || (OVEN.test(l.f) && DURATION.test(l.f))))
        )
          break;
        if (state === 'skip') {
          notes.push(i);
          break;
        }
        if (state === 'food' && headed && l.number === null && describes(l.text)) {
          addFood(i, l.text);
          break;
        }
        if (
          state === 'food' &&
          l.number === null &&
          !/[.!]$/.test(l.text) &&
          ((headed && wordCount(l.text) <= 10 && closed(i)) ||
            // "saft von 3 gepressten limetten": in small letters it looks like a verb.
            (LEAD_UNIT.test(l.f) && wordCount(l.text) <= 8 && isBetweenFoods(i)) ||
            // "Roast chicken" between two ingredients is one, too.
            (namedLikeOrder(l.f) &&
              !l.blankBefore &&
              (kinds[i - 1] === 'food' || kinds[i - 1] === 'name') &&
              (kinds[i + 1] === 'food' || kinds[i + 1] === 'name') &&
              !lines[i + 1]!.blankBefore))
        ) {
          addFood(i, l.text);
          break;
        }
        if (over && l.number === null && !(mentioned(l.f) >= 2 && !PROMO.test(l.f) && !/\?$/.test(l.text))) break;
        if (ingredients.length >= 2 || stepsHeaded) {
          state = 'steps';
          over = false;
          addStep(i, stepsHeaded);
        } else early.push(i);
        break;
      case 'name': {
        const items = commaItems(l.text, headed && !ingredients.length && !l.bullet);
        if (
          state === 'food' &&
          !ingredients.length &&
          (!headed ? l.blankBefore : several && kinds[i - 1] === 'recipe') &&
          kinds[i + 1] === 'food'
        ) {
          first = i + 1;
          break;
        }
        // "WET", "DRY": a part of the list, not something to put in.
        if (
          state === 'food' &&
          l.blankBefore &&
          ingredients.length &&
          /\p{Lu}{3}/u.test(l.text) &&
          !/[\p{Ll}\d]/u.test(l.text) &&
          foodAhead(i + 1, 1)
        )
          break;
        if (!items && isAmongSteps(i)) {
          state = 'steps';
          addStep(i, true);
          break;
        }
        if (state === 'food') {
          const names = namesFrom(i),
            last = kinds[i + names];
          const stray =
            l.blankBefore &&
            ingredients.length >= 3 &&
            !foodAhead(i + 1, 1) &&
            !(names <= 4 && (last === 'steps' || last === 'do' || last === 'component')) &&
            !(headed && names >= 2);
          if (
            l.number === null &&
            /\.$/.test(l.text) &&
            wordCount(l.text) >= 5 &&
            !items &&
            !ingredients.some((x) => /\.$/.test(x)) &&
            ingredients.length >= 2
          ) {
            state = 'steps';
            addStep(i, true);
          } else if (stray) state = 'between';
          else for (const x of items ?? [l.text]) addFood(i, x);
        } else if (
          state === 'steps' &&
          !over &&
          !/\?$/.test(l.text) &&
          (l.number !== null ||
            (stepsHeaded &&
              (l.bullet ||
                wordCount(l.text) >= 4 ||
                /\.$/.test(l.text) ||
                // "Sear the steak", "Abschmecken": no list of verbs is ever complete.
                (!l.blankBefore && steps[steps.length - 1]?.at === i - 1))))
        )
          addStep(i, stepsHeaded);
        break;
      }
      case 'chat': {
        const items = state === 'steps' ? null : commaItems(l.text, false);
        if (items) {
          state = 'food';
          for (const x of items) addFood(i, x);
          break;
        }
        if (isAmongSteps(i)) {
          state = 'steps';
          addStep(i, true);
          break;
        }
        const lastStep = steps[steps.length - 1];
        // "3. Cook for 15 minutes.", "Be patient, it thickens late …", "4. Serve.": it goes with the third.
        if (state === 'steps' && stepsHeaded && !over && l.number === null && lastStep && isBetweenNumbers(i)) {
          if (!PROMO.test(l.f) && !/\?$/.test(l.text)) lastStep.text += ` ${l.text}`;
          break;
        }
        const numbered = steps.length >= 2 && lines[steps[steps.length - 1]!.at]!.number !== null;
        if (
          state === 'steps' &&
          !/\?$/.test(l.text) &&
          !over &&
          !(numbered && l.number === null) &&
          (stepsHeaded || l.number !== null || (l.bullet && lines[steps[steps.length - 1]!.at]!.bullet))
        )
          addStep(i, stepsHeaded);
        else if (state === 'steps' && !stepsHeaded) over = true;
        else if (
          state === 'food' &&
          !/\?$/.test(l.text) &&
          // "Onions sliced (I take 2-3)", "6 cups of broth. I would make it …" between two others.
          ((isBetweenFoods(i) &&
            (leadingAmount(l.f)?.unit || wordCount(l.text.replace(/\([^)]*\)/g, ' ')) <= 7) &&
            !PROMO.test(l.f)) ||
            (headed && describes(l.text)) ||
            (headed &&
              (l.bullet || leadingAmount(l.f) || isInside(i)) &&
              !CHATTY.test(l.f) &&
              !/(?:^|[^a-z])(?:du|dich|dir|euch|you|your|siz)(?![a-z])/.test(l.f)) ||
            (kinds[i - 1] === 'component' && !commands(l.text) && l.text.split(',').length >= 3))
        )
          addFood(i, l.text);
        else if (state === 'food' && !isBetweenFoods(i)) state = 'between';
        break;
      }
    }
  }

  // Without a heading, a line is a step when it reads like one: it names something from the list, the heat, or several actions.
  const readsLikeStep = (i: number) => {
    const l = lines[i]!,
      n = commands(l.text);
    if (l.number !== null || (OVEN.test(l.f) && DURATION.test(l.f))) return true;
    if (
      n &&
      ENGLISH_ORDER.test(l.f) &&
      (kinds[i - 1] === 'food' || kinds[i - 1] === 'do') &&
      !PROMO.test(l.f) &&
      !CHATTY.test(l.f)
    )
      return true;
    return (
      (n >= 3 || mentioned(l.f) >= 1 || DURATION.test(l.f) || (n >= 1 && !SENTENCE.test(l.f))) &&
      !(SENTENCE.test(l.f) && n <= 1)
    );
  };
  const isStep = (at: number | undefined) => at !== undefined && !lines[at]!.blankBefore && readsLikeStep(at);
  let chosen = steps
    .filter(
      (s, i) =>
        s.sure ||
        readsLikeStep(s.at) ||
        // In the middle of a paragraph of steps, whatever it sounds like.
        (!lines[s.at]!.blankBefore &&
          steps[i - 1]?.at === s.at - 1 &&
          readsLikeStep(s.at - 1) &&
          steps[i + 1]?.at === s.at + 1 &&
          isStep(s.at + 1)),
    )
    .map((s) => s.text);
  if (!stepsHeaded && ingredients.length >= 2) {
    const before = early.filter((i) => readsLikeStep(i) && !SENTENCE.test(lines[i]!.f) && !PROMO.test(lines[i]!.f));
    // Told twice, at length above the list and in short below it: the second one belongs to the list.
    const below = new Set(chosen.flatMap(nameWords).map((w) => w.slice(0, 5))),
      above = before.flatMap((i) => nameWords(lines[i]!.text)).map((w) => w.slice(0, 5));
    const isTwice = above.filter((w) => below.has(w)).length >= above.length * 0.6;
    if (!isTwice && (before.length >= 2 || (!chosen.length && before.some((i) => commands(lines[i]!.text) >= 4))))
      chosen = [...before.map((i) => lines[i]!.text), ...chosen];
  }
  if (!chosen.length && ingredients.length >= 2)
    chosen = notes.filter(readsLikeStep).map((i) => lines[i]!.text.replace(/^(?:not|note|tipp?|hinweis)\s*:\s*/i, ''));

  // "Backzeit: 45 Minuten bei 180 °C" is the only word about the oven in some texts.
  if (heat >= 0 && !chosen.some((x) => /\d\s*(?:°|º|grad|derece|degree)/.test(fold(x)))) chosen.push(lines[heat]!.text);

  const food = ingredients
    .filter((x) => {
      const f = fold(x),
        a = leadingAmount(f);
      return /[a-z]/.test(f) && !(a && /…\s*$/.test(x) && !/[a-z]/.test(f.slice(a.end)));
    })
    .filter((x, i, all) => !(i === all.length - 1 && i > 0 && /…\s*$/.test(x) && wordCount(x) === 1))
    .map((x) => x.replace(/\s*(?:…|\.{3})$/, ''));
  // "4 sets of 12 squats", "2 minutes plank": a list with amounts, but nothing out of a kitchen.
  const edible = food.map(fold).some((f) => MEASURE.test(f) || FOOD_WORD.test(f) || foodLang(f) !== null);
  const enough = headed
    ? food.length >= 2 && (amounts > 0 || food.length >= 3)
    : amounts >= 2 && food.length >= 2 && edible;
  if (!enough) {
    // No list, but someone tells how it is made ("Tencereye suyu koyuyoruz, şekeri ekleyip ..."): the
    // sentences go into the steps, and the cook writes the list.
    const told = lines
      .map((_, i) => i)
      .filter(
        (i) =>
          i < end &&
          kinds[i] === 'do' &&
          !/(?:tarifi|rezept|recipe)\s*[:;]?$/.test(lines[i]!.f) &&
          !PROMO.test(fold(withoutTail(lines[i]!.text))) &&
          (steps.some((x) => x.at === i) || early.includes(i)),
      );
    const orders = told.reduce(
      (n, i) => n + commands(lines[i]!.text) - (lines[i]!.f.match(TR_LINKING)?.length ?? 0),
      0,
    );
    if (
      orders < 4 ||
      !told.some((i) => FOOD_WORD.test(lines[i]!.f) || DURATION.test(lines[i]!.f)) ||
      (orders < 6 && told.every((i) => CHATTY.test(lines[i]!.f)))
    )
      return null;
    return {
      title: findTitle(lines, kinds, told[0]!),
      servings: readServings(lines.filter((_, i) => !told.includes(i))) ?? readServings(told.map((i) => lines[i]!)),
      minutes: null,
      prepMinutes: 0,
      ingredients: [],
      steps: told.map((i) => withoutTail(lines[i]!.text)),
    };
  }

  const at = first < 0 ? 0 : first;
  const stepLines = new Set(steps.map((s) => s.at));
  const talk = lines.slice(0, end).filter((l, i) => !l.noise && !stepLines.has(i) && (kinds[i] !== 'food' || i <= at));
  const labels = lines
    .slice(0, end)
    .filter((l, i) => !l.noise && !(stepLines.has(i) && stepsHeaded))
    .map((l) => l.f)
    .join('\n');
  const time = readTime(labels, talk.map((l) => l.f).join('\n'));
  return {
    title: findTitle(lines, kinds, at),
    // "Ergibt 4 Tassen." often closes the last step.
    servings: readServings(talk) ?? readServings(lines.filter((_, i) => stepLines.has(i))),
    minutes: time?.minutes ?? null,
    prepMinutes: time?.prep ?? 0,
    ingredients: food,
    steps: chosen,
  };
}
