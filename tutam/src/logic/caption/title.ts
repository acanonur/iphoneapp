/**
 * The name of the dish. Captions rarely say it on a line of its own: it hides
 * in "… tarifi", behind "Zutaten für", or between two pictures.
 */

import {
  commands,
  COMPONENT_WORD,
  DISH,
  EN_DE_FOR,
  fold,
  H_INGREDIENTS,
  leadingAmount,
  PART,
  PICTURE,
  PICTURES,
  plain,
  PROMO,
  SENTENCE,
  TR_FOR,
  wordCount,
} from './words';
import { classify, type Kind, type Line, toLines } from './lines';

// ---------------------------------------------------------------- title

function tidyTitle(text: string): string | null {
  let t = text
    .replace(PICTURES, ' ')
    .replace(/\((?:from |von |by )?@[^)]*\)?/gi, ' ')
    .replace(/#/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "Tonight's dinner: the red pepper soup"; "Bean salad, the perfect summer recipe"
  const colon = /^[^:]{3,45}:\s+(?:the |a |an |der |die |das |ein |eine )?(.{4,60})$/i.exec(t);
  if (colon && DISH.test(fold(colon[1]!))) t = colon[1]!;
  const comma = /^([^,]{4,50}),\s+(?:the|a|an|your|my|der|die|das|ein|eine|mit|bir|en)\s/i.exec(t);
  if (comma && DISH.test(fold(comma[1]!))) t = comma[1]!;
  t = t
    .replace(/^(?:anzeige|werbung|ad|reklam)\s*[|:/-]\s*/i, '')
    // "Rezept für 1 Zopf", "Recipe for 12 muffins"
    .replace(
      /^(?:recipe|rezept|tarif)\s*(?:(?:for|für)\s+(?:(?:\d{1,3}|eine?n?|an?)\s+(?=\p{L}{3}))?|(?::|-|–)?\s+)/iu,
      '',
    );
  t = t
    .replace(/^[\s*"'“”„:;,.!|~–-]+|[\s*"'“”„:;,.!|~–(-]+$/g, '')
    .replace(/^\d{1,3}(?:\s*-\s*\d+)?\s*kişilik\s+/iu, '')
    .replace(/\s*(?:für|for)\s+\d+\s+(?:personen|portionen|people|persons)$/iu, '')
    .replace(/\s*\(\s*\d+\s*[\p{L} ]*\)?$/u, '')
    .replace(/^(?:evde (?:yapılacak|yapabileceğiniz) )?(?:en (?:kolay|iyi|pratik|güzel|lezzetli) ?)+/iu, '')
    .replace(/^how to make:?\s+(?:the |a |an |my |your )?(?:best |perfect |easiest )?/i, '')
    .replace(/\s+at home$/i, '');
  t = t
    .replace(/(\p{L}+?[ıiuü])n[ıiuü]n\s+tarifi$/iu, '$1')
    .replace(
      /\s*(?:\(|- )?(?:nefis |pratik |nach (?:omas|mamas|meinem|unserem|eigenem) )?(?:tar[iİ]f(?:[iİ]|ler[iİ])|rezept|recipe)$/i,
      '',
    );
  // "Deftige Linsensuppe zubereiten und kochen", "Apfelkuchen backen wie Oma"
  const making =
    /^(.{4,45}?)\s+(?:(?:selbst|selber|einfach|schnell|richtig)\s+)*(?:zubereiten|kochen|backen|machen)(?:\s.*)?$/i.exec(
      t,
    );
  if (making && DISH.test(fold(making[1]!))) t = making[1]!;
  t = t.replace(/^[\s*"'“”„:;,.!|~–-]+|[\s*"'“”„:;,.!?‼⁉|~–(-]+$/g, '').trim();
  // 'Onion tart from "My Kitchen"' keeps the mark that closes the quotation.
  if (/“[^“”]*$/.test(t)) t += '”';
  else if (/„[^“”]*$/.test(t)) t += '“';
  else if ((t.match(/"/g)?.length ?? 0) % 2) t += '"';
  return t.length >= 3 &&
    wordCount(t) <= 14 &&
    !/^(?:ve|ile|und|and|mit|with)\s/i.test(t) &&
    !/^(?:tarif[a-z]*|recipes?|rezepte?|(?:(?:super|easy|quick|simple|delicious|amazing|best|my|new|great|favou?rite|lecker\w*|einfach\w*|schnell\w*)\s?)+)$/.test(
      fold(t),
    )
    ? t
    : null;
}
const GREETING =
  /^(?:tonight|today|heute|bugun|hallo|hi|hey|hello|merhaba|selam|guten (?:morgen|tag|abend)|gunaydin|good (?:morning|evening))(?![a-z])/;
const NOT_NAME =
  /^(?:bir|bu|su|o|cok|en|ve|ile|nefis|kolay|pratik|lezzetli|enfes|muhtesem|sahane|harika|ozel|gercek|efsane|mukemmel|basit|hizli|yeni|bol|citir|kiyir|puf|usulu|yapimi|icin|gibi|olan|olacak|usul|kivaminda|kivamda|ev|evde|sizlere|sizlerle|bugun|iste|hazir|tam)$|(?:an|en|dik|dig[iu]|acak|ecek|arak|erek|ip|up|inda|inde|unda|unde|ayan|eyen)$/;
/** The name in front of "tarifi": "fırından yeni çıkan sıcacık üzümlü cevizli kek tarifi". */
function beforeTarifi(piece: string): string | null {
  const m = /^(.*?)\s+(?:tar[iİ]f[iİ](?:m|m[iİ]|n[iİ]|m[iİ]z|m[iİ]z[iİ])?|tar[iİ]fler[iİ])(?!\p{L})/iu.exec(piece);
  if (!m) return null;
  const words = m[1]!.split(/[.!?:;,"“”]\s*|\s+/).filter(Boolean),
    tail = m[1]!
      .split(/[.!?:;,"“”]/)
      .pop()!
      .split(/\s+/)
      .filter(Boolean);
  if (words.length <= 5) return `${m[1]} tarifi`;
  const name: string[] = [];
  while (tail.length && name.length < 5) {
    const w = tail.pop()!;
    if (NOT_NAME.test(fold(w)) && !/^\p{Lu}\p{Ll}/u.test(w)) break;
    name.unshift(w);
  }
  return name.length >= 2 ? `${name.join(' ')} tarifi` : null;
}
const FOR_DISH = [
  /^(.{3,50}?)\s+(?:için|İçin|İÇİN|icin)\s+(?:gerekli\s+|gereken\s+)?malzemeler/i,
  /^(?:die\s+)?(?:zutaten|ingredients)\s+(?:für|for)\s+(?:(?:den|die|das|einen|eine|ein|the|a|an)\s+)?(\p{L}[^\d(:]{3,50})/iu,
];
/** "Zutaten für den Biskuitteig" stands above a part of the dish. */
const PART_OF_DISH = /[a-z]{3}(?:teig|boden|fullung|belag|streusel|glasur|guss|gus|creme|deko|dekoration)$/;
/** "Kuchenrezept", "Çorba tarifi": a kind of dish, and the name comes later. */
const ONLY_A_KIND =
  /^(?:kuchen|torte|suppe|salat|auflauf|brot|kekse|platzchen|nudeln?|cake|cookies?|soup|stew|bread|pie|salad|pasta|pizza|corba|kofte|borek|kek|kurabiye|salata|pilav|makarna|tatli|pogaca|ekmek|dessert|snack|smoothie|cocktail)$/;
/** "Dieser Apfel-Nuss-Kuchen ist ...", "This Roasted Pepper Dip is ...". */
const THIS_DISH = [
  /\b[Dd]ies(?:er|e|es|en)\s+(?:\p{Ll}+e[rsn]?\s+){0,2}((?:\p{Lu}[\p{L}'’-]{3,})(?:\s+(?:im|mit|und|&|aus|vom|von|nach|auf|in|ohne|\p{Lu}[\p{L}'’-]+))*)/u,
  /(?:^|[.!?]\s)This\s+((?:\p{Lu}[\p{L}'’-]+\s?){2,6})(?:is|are|was|recipe|comes|has)\b/u,
  /(?:^|[.!?]\s)This\s+([\p{L}'’ -]{4,45}?)\s+recipe\b/iu,
  /\b(?:recipe for|rezept für)\s+([\p{L}'’ -]{4,45}?)(?=\s*(?:[.,!?:]|$))/iu,
  /\s[-–—]\s+(?:the|our|my|a|der|die|das|ein|eine)\s+((?:\p{Lu}[\p{L}'’-]+\s*){1,5})(?=\s*(?:[.!]|$))/u,
  /\bthis\s+(?:(?:super|easy|quick|simple|delicious|amazing|best|my)\s+)*([\p{L}'’ -]{4,45}?)\s+recipe\b/iu,
  /(?:^|[^\p{L}])((?:\p{Lu}[\p{L}'’]+\s+){1,5})tarif(?:i|im|imi|ini|imiz|imizi)(?!\p{L})/u,
  /\b(?:wir|ich)\s+(?:heute\s+)?(?:mal\s+|euch\s+|eine?n?\s+)*(\p{Lu}[\p{L}-]{3,}(?:\s+(?:mit|und|&|aus|vom|von|nach|im|in|\p{Lu}[\p{L}-]+))*)\s+(?:zubereiten|kochen|backen|machen)\b/u,
];

export function findTitle(lines: readonly Line[], kinds: readonly Kind[], first: number): string | null {
  for (const l of lines) {
    const m =
      /^(?:evde )?(.{4,50}?)\s+(?:tarifi\s+)?nas[ıi]l\s+(?:yap[ıi]l[ıi]r|haz[ıi]rlan[ıi]r|pi[şs]iril[iı]r)(?:\s*\??|\s+ve\s.{0,40})$/i.exec(
        l.text,
      );
    if (m && !l.noise && DISH.test(fold(m[1]!)) && !PROMO.test(l.f)) return tidyTitle(m[1]!);
  }
  for (const l of lines.slice(0, first + 2))
    for (const p of FOR_DISH) {
      const m = p.exec(l.text);
      if (
        m &&
        !PART.test(plain(fold(m[1]!))) &&
        !PART_OF_DISH.test(plain(fold(m[1]!))) &&
        !/^(?:eine?|einen|den|die|das|an?|the|ca\.?)$/i.test(m[1]!.trim()) &&
        !/person|portion|gläser|stück|people|serving|form|blech|cake pan|tin\b/i.test(m[1]!)
      )
        return tidyTitle(m[1]!);
    }
  const above = lines[first] && /^(\S+ .{2,38}?)\s+(?:ingredients|zutaten|malzemeleri)\s*:?$/i.exec(lines[first]!.text); // "Banana Muffin Ingredients:"
  if (above && DISH.test(fold(above[1]!)) && !H_INGREDIENTS.test(plain(fold(above[1]!)))) return tidyTitle(above[1]!);
  let best: string | null = null,
    bestScore = 2;
  const talk = lines.slice(0, first).filter((l) => !l.noise).length;
  const upTo =
    kinds[first] === 'component' && !TR_FOR.test(plain(lines[first]!.f)) && !EN_DE_FOR.test(plain(lines[first]!.f))
      ? first + 1
      : first;
  /** "3 Ingredient Pancakes", "3 Malzemeli Kurabiye" above the heading of the list: a number, and no amount. */
  const isCounted = (i: number) =>
    kinds[i] === 'food' &&
    kinds[first] === 'ingredients' &&
    !leadingAmount(lines[i]!.f)?.unit &&
    (DISH.test(lines[i]!.f) || /ingredient|zutaten|malzemeli/.test(lines[i]!.f));
  /** Right above the list, and written like a name: "Creamy Mushroom Orzo", "Fırında Sebzeli Orzo". */
  const isNamed = (t: string) => {
    const long = t.split(/\s+/).filter((w) => /\p{L}{4}/u.test(w));
    return (
      wordCount(t) >= 2 &&
      wordCount(t) <= 7 &&
      long.length > 0 &&
      // Not "bei 1 Tag Einlegezeit".
      [t, ...long].every((w) => /^[^\p{L}]*\p{Lu}/u.test(w))
    );
  };
  lines.slice(0, upTo).forEach((l, i) => {
    if (
      !(['name', 'chat', 'do', 'promo', 'recipe', 'component', 'time'].includes(kinds[i]!) || isCounted(i)) ||
      (kinds[i] === 'component' && COMPONENT_WORD.test(l.f))
    )
      return;
    // A line can hold the name and a sentence after it.
    const pieces = l.text
      .split(new RegExp(`${PICTURE}+|(?<=[.!?])\\s+|\\s(?:[|–—]|//?)\\s`, 'u'))
      .filter((x) => /\p{L}/u.test(x ?? '') && !/^\s*(?:anzeige|werbung|ad|reklam)\s*$/i.test(x));
    pieces.forEach((piece, j) => {
      if (/^\s*\p{Ll}/u.test(piece) && j > 0 && !/\s(?:tarifi|rezept|recipe)\s*[.!]?$/i.test(piece)) return; // the rest of a sentence
      const asRecipe = /(?:tarifi|rezept|recipe)(?![a-z])/i.test(piece);
      const t = tidyTitle(beforeTarifi(piece) ?? piece);
      if (!t || GREETING.test(plain(fold(t)))) return;
      const words = wordCount(t),
        f = fold(t);
      let s = words <= 8 ? 2 : words <= 11 ? 0.5 : -2;
      if (j === 0 && (i === 0 || talk === 1)) s += 1.5;
      if (i === first - 1 && (words > 1 || DISH.test(f))) s += kinds[i] === 'name' && isNamed(t) ? 2 : 1;
      // One word right above the list, on a line of its own: "Eierlikör".
      else if (i === first - 1 && kinds[i] === 'name' && l.blankBefore && /^\p{Lu}\p{Ll}{4}/u.test(t)) s += 1.5;
      if (ONLY_A_KIND.test(f)) s -= 1;
      else if (DISH.test(f)) s += 2;
      if (asRecipe) s += 1.5;
      if (/\?$/.test(piece)) s -= 3;
      if (/…$/.test(piece) || (/\.$/.test(piece) && !asRecipe && !(i === 0 && j === 0 && words <= 5))) s -= 1.5;
      if (/!$/.test(piece)) s -= 0.5;
      if (SENTENCE.test(f)) s -= asRecipe ? 3 : 4;
      if (/(?:tarifler|rezepte|recipes)$/.test(f)) s -= 3;
      if (j > 0 && !DISH.test(f) && !asRecipe) s -= 1.5;
      if (PROMO.test(f) || /@/.test(t)) s -= 4;
      if (commands(t)) s -= 1.5;
      if (t === t.toUpperCase() && /\p{Lu}{3}/u.test(t)) s += 1;
      if (s > bestScore) {
        bestScore = s;
        best = t;
      }
    });
  });
  if (bestScore >= 3.5) return best;
  for (const l of lines.slice(0, first))
    for (const p of THIS_DISH) {
      const m = p.exec(l.text);
      const t =
        m &&
        !SENTENCE.test(fold(m[1]!)) &&
        !/^(?:video|rezept|kanal|gericht|kombination|art|recipe|jahr|woche|sommer|winter|tage?)\b/i.test(m[1]!)
          ? tidyTitle(m[1]!)
          : null;
      if (t) return t.replace(/\s+(?:im|mit|und|&|aus|vom|von|nach|auf|in|ohne)$/i, '');
    }
  return best;
}

/**
 * The dish in the title of a video or a post: "EASY Lemonade Recipe | How to
 * make it at home" -> "EASY Lemonade". Null when the title only advertises.
 */
export function dishFromTitle(title: string): string | null {
  const lines = toLines(title);
  return lines.length === 0 ? null : findTitle(lines, lines.map(classify), lines.length);
}
