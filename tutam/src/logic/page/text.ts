/**
 * Reading a recipe the way a person does: by its headings.
 *
 * For pages without recipe data — most Turkish news sites, old blogs, shops.
 * The page is a list of lines; "Malzemeler", "Zutaten" or "Ingredients" starts
 * the ingredients, "Yapılışı", "Zubereitung" or "Method" the steps. The result
 * is a draft for the user to check, so a missed tip matters less than a
 * paragraph of the site's own text in the recipe.
 */

import { attr, textLines, walk, type El, type Line } from './html';
import { commaItems, FOOD_WORD } from '../caption/lines';
import { commands, COMPONENT_WORD, CUP_SIZE, DISH, isThingForUse, leadingAmount, listenFor } from '../caption/words';
import { parseIngredient, parseQuantity, UNIT_ALIASES } from '../parseIngredient';
import { fold } from '../search';
import { minutesAt, minutesIn } from '../steps';

export interface PageRecipe {
  title: string;
  ingredients: string[];
  /** Names of parts ("Für den Teig"), each with the index of its first ingredient. */
  groups: { at: number; name: string }[];
  steps: string[];
  /** Tips and notes under the steps. */
  notes: string[];
  /** Null when the page does not say. */
  servings: number | null;
  prepMinutes: number;
  cookMinutes: number;
  totalMinutes: number;
}

// ---------------------------------------------------------------- one line --

interface Row extends Line {
  /** The text folded for comparing, without bullets, numbering and end punctuation. */
  key: string;
  /** Looks like a heading: a heading tag, all bold, or a short line that ends in a colon. */
  heading: boolean;
  amount: boolean;
  /** The text without what stands in brackets: how long the line really is. */
  core: string;
}

const BULLET = /^(?:[-–—•●○◦▪■□▢►▸▶✓✔✅☑︎*·~»›➤👉]+\s*)+/u;
const NUMBERING =
  /^(?:(?:adim|schritt|step)\s*\d{1,2}\s*(?:[.):]|[-–]\s)|\d{1,2}(?:\s*[.):](?!\d)|[-–]\s|\s+[-–]\s(?!\s*\d)))\s*/i;

/** "2. …", "Schritt 2 – …", "Step 2". */
const NUMBERED = new RegExp(`${NUMBERING.source}|^(?:schritt|step|adim)\\s*\\d`);

const MONTHS =
  'ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik|januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|okt|dez';
/** Lines that start with a number and are no ingredient: dates, times, the heat of an oven, counters, nutrition. */
const NOT_AMOUNT = new RegExp(
  `^\\d{2,3}\\s*(?:°|º|derece|grad|degrees?)|^\\d{1,2}\\.?\\s+(?:${MONTHS})\\b|^\\d{1,2}[./]\\d{1,2}[./]\\d{2,4}|^\\d{1,2}:\\d{2}|^\\d+\\s*(?:yorum|yanit|comments?|kommentare?|antworten|responses?|replies|views|kisilik|kisi|portionen|personen|servings?|dk|dakika|min|minuten|minutes?|std|stunden?|hours?|saat|kcal|kalori|gun|tage|days)\\b|^\\d+(?:[.,]\\d+)?\\s*(?:%|/\\s*\\d+\\s*$)`,
);
const ONLY_A_YIELD =
  /^(?:ca\.? |fur )?\d+(?:\s*[-–]\s*\d+)?\s*(?:portion(?:en)?|person(?:en)?|gla(?:s|ser)|stucke?|kisilik|porsiyon|servings?|adet)$/;
const NUMBER_WORD =
  'yarim|ceyrek|bir|iki|uc|dort|bes|alti|birkac|biraz|bolca|aldigi|bucuk|ein|eine|einen|zwei|drei|vier|funf|sechs|halbe?[rsn]?|etwas|einige|wenig|one|two|three|four|five|six|half|some|a few|an? (?:handful|pinch|dash|splash|bunch|knob|little|small|large|squeeze|drizzle|cup|tablespoon|teaspoon|can|clove|piece|slice|sprig|stick)|pinch|dash|handful|juice|zest|prise';
const AMOUNT = new RegExp(
  `^(?:(?:ca|etwa|ungefahr|about|approx|yaklasik|gut|je|max|min|ggf|evtl|eventuell|optional)[.:]?\\s+)?(?:[.,]?\\d|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|(?:${NUMBER_WORD})\\b)`,
);

const HEADING_TAG = /^h[1-6]$|^(?:dt|th|caption|summary)$/;

/** For comparing: without bullets, numbering, capitals, accents and what a line ends in. */
const keyOf = (text: string): string =>
  fold(text.replace(BULLET, ''))
    .replace(/[\s:;.,!…*~_–—-]+$/u, '')
    .replace(NUMBERING, '');

function toRow(line: Line): Row {
  const bare = line.text.replace(BULLET, '');
  const key = keyOf(line.text);
  const start = fold(bare);
  return {
    ...line,
    text: bare.trim(),
    key,
    core: bare.replace(/\s*\([^()]*\)?/g, '').trim(),
    heading:
      line.text.length <= 120 &&
      (HEADING_TAG.test(line.tag) || line.bold || (/[:;]\s*$/.test(line.text) && line.text.length <= 70)),
    amount:
      AMOUNT.test(start) &&
      !NOT_AMOUNT.test(start) &&
      !ONLY_A_YIELD.test(key) &&
      bare.replace(/\s*\([^()]*\)?/g, '').length <= 160,
  };
}

// ---------------------------------------------------------------- headings --

const INGREDIENTS_WORD = /\b(?:ingredients?|zutaten(?:liste)?|malzeme(?:ler|leri|lerimiz|si|lerin)?|icindekiler)\b/;
const INGREDIENTS_PHRASE =
  /^(?:(?:what )?you(?:'|’)?(?:ll| will)? need|what (?:you|we) need|(?:das |was |dafur |dazu |wir )?(?:brauchst|braucht|brauchen|benotigst|benotigen|benotigt)\b.{0,20}|(?:du|ihr|sie|man) (?:brauchst|braucht|brauchen|benotigst|benotigt|benotigen)\b.{0,20}|neler (?:lazim|gerekli)|gerekenler)$/;

const STEPS_WORD =
  '(?:directions?|instructions?|method|preparation(?: method)?|procedure|how to (?:make|prepare|cook)\\b.*|steps?|zubereitung(?:sschritte)?|anleitung|arbeitsschritte|zubereiten|(?:und )?so (?:geht|wird|machst|backen|bereiten|gelingt|schnell|einfach)\\b.*|die zubereitung\\b.*|yapilis(?:i|lari)?|hazirlanis(?:i|lari)?|hazirlanma(?:si)?|hazirlama(?:si)?|yapim(?:i| asamalari)?|hazirlik asamasi|yapma sekli|tarif(?:i)?|pisirilmesi|pisirme|uygulanisi|adim adim(?: .{1,20})?)';
/** Says "how it is made" and no more, so it never names a dish: "Zubereitung", "Kremanın Yapılışı". */
const ONLY_STEPS =
  /(?:^|\s)(?:yapilis\w*|hazirlanis\w*|hazirlanma\w*|zubereitung|anleitung|method|preparation|procedure|directions?|instructions?|steps?)\??$/;
/** The whole line is a heading for the steps, a dish name in front allowed: "Karnıyarık Nasıl Yapılır?". */
const STEPS_HEADING = new RegExp(
  `^(?:.{0,60}\\s)?(?:${STEPS_WORD}|(?:.{2,60}\\b)?nasil (?:yapilir|hazirlanir|pisirilir)\\b.{0,20})\\??$|^hazirlik$`,
);
/** "Limonlu cheesecake tarifi" is more often a link to another recipe than the heading over the steps of this one. */
const DISH_TARIFI =
  /^(?!(?:\S+ )?(?:hamuru?n?|sosu?n?|kremasi?n?|kremanin|serbeti?n?|harci?n?|ici?n?|dolgunun) tarifi)\S.*\starifi\??$/;
/** The heading and the first step share a line: "Yapılışı: Yumurta ve şekeri çırpın." */
const STEPS_INLINE = new RegExp(`^${STEPS_WORD}\\s*[:;–-]\\s*(?=\\S)`);

/**
 * Where a recipe's text is over: tips, sharing, comments, sources. Several of these words also open a step — "Tip the
 * flour into a bowl", "Teilen Sie den Teig", "Weitere 10 Minuten backen", "Diğer taraftan" — so they count only as a
 * heading or together with a word about the site.
 */
const END =
  /^(?:afiyet (?:seker )?olsun|puf nokta|(?:.{0,40} )?puf noktalari|onemli not|ipuclari|ipucu|servis onerisi|guten appetit|enjoy\b|bon appetit|not(?:lar)?(?:$|\s*:)|notes?(?:$|\s*:)|tipps?\b|tips\b|tip(?:$|\s*:)|hinweis|anmerkung|nahrwert|nutrition|besin deger|kalori|utensilien|equipment|etiketler|labels|tags\b|schlagwort|posted (?:by|in|at)|gonderen|eingestellt von|verfasst von|diesen post|bunu (?:e-?posta|paylas)|share(?:$|\s*:| (?:this|on|via|with|or|and|your|recipe|post|article)\b)|teilen(?:$|\s*:| (?:auf|mit|via|per)\b)|paylas(?:in|iniz|im)?\b|sosyal medya|kaynak\b|quellen?(?:$|\s*:)|source\b|yorum|\d+ (?:yorum|kommentar|comment|yanit|antwort)|kommentar|comments?\b|leave a (?:reply|comment)|schreibe einen|click here|\d+ begen|tweet|facebook|bir (?:yanit|cevap|yorum)|related|you (?:might|may) also|das konnte|mehr zum|weitere (?:\S+ ){0,2}(?:rezept|artikel|beitrag|info|them|link|news|nachricht|idee|produkt|bild|video)|ahnliche|lesen sie|lies auch|lesenswert|(?:bunlar da |bu tarifler de )?ilgini(?:zi)? cek|benzer (?!sekilde)|(?:\S+[ -]){0,3}e.?ticaret (?:sistem|paket|altyapi|yazilim)|diger (?:\S+ )?(?:haber|tarif|yazi|icerik|konu|gonderi|urun|kategori)|onceki yazi|sonraki yazi|newer post|neuerer post|daha yeni|subscribe|newsletter|abonnieren|liebe gruss|alles liebe|lg\b|xoxo|viel spass|sevgiler|video(?:lu)? |rezept (?:download|drucken)|print\b|drucken|storage\b|aufbewahrung|variation|photo(?:s|graph\w*)? (?:by|credit|courtesy)|(?:this |the )?recipe (?:was |is |has been )?(?:first |originally )?(?:by\b|from\b|courtesy|adapted|featured|appear|publish|reprinted)|(?:join|follow) us\b|bizi takip|link abrufen|get link|baglantiyi al)/;

/** Lines inside a recipe that belong to the site, not to the recipe. */
const NOISE =
  /^(?:reklam|anzeige|werbung(?: uberspringen)?|haberin devami|advertisement|(?:mehr|weniger) anzeigen|\[?\s*(?:edit|bearbeiten|degistir)\b.*|(?:jump|skip) to .{1,30}|zu(?:m rezept| den zutaten)|(?:tarife|malzemelere) git|print recipe|not ekle.*|tarifi yazdir|image source.*|foto(?:graf)?s?\s*:.*|©.*|bild\s*:.*|quelle: .*|daha fazla.*goster|devamini oku|tumunu gor|metric|us customary|.*\bnewsletter\b.*|cook mode.*|umrechnen|1x|2x|3x|.{0,30}einkaufsliste.{0,20}|bei google.*|.{0,30}(?:speichern|kaydet))$/;
/** "Schritt 2", "3 / 5" on a line of its own only counts the steps. */
const STEP_LABEL =
  /^(?:(?:schritt|step|adim)?\s*\d{1,2}(?:\s*(?:\/|von|of)\s*\d{1,2})?|\d{1,2}\.? (?:adim|schritte?|steps?)|schritt|step|adim)$/;

/** "Backzeit: ca. 20 Minuten", "Hazırlama süresi: 10 dk": facts about the recipe, not a step. */
const ONLY_A_TIME =
  /^(?:[a-z/ -]{3,30}\s*:\s*)?(?:ca\.?|etwa|yaklasik|about)?\s*\d+(?:\s*(?:-|–|bis|to)\s*\d+)?\s*(?:°\s*c?\b.{0,30}|dk|dakika|min(?:uten|utes|s)?|std|stunden?|hours?|saat)\.?$/;

/** "Yields 10 to 12 pancakes.", "Makes 8 servings. Preparation time 30 minutes.", "Ergibt etwa 24 Stück" */
const SAYS_THE_YIELD =
  /^(?:yields?|makes|serves|ergibt|reicht fur)\s*:?\s+(?:(?:about|approximately|ca\.?|etwa|ungefahr)\s+)?\d[^.!]{0,30}(?:[.!]\s+[a-z ]{3,30}time:? \d+ [a-z]+)*[.!]?$/;

/** "Fertig in 90 Minuten!", "Ready in 20 minutes" */
const READY_IN = /^(?:fertig|bereit|ready) in (?:(?:about|ca|etwa)\.? )?\d+ ?(?:min[a-z]*|std|stunden?|hours?)$/;

/** "1 bardak = 200 ml", "düdüklü tencere= 8lt": how big the cup or the pot is. */
const SAYS_THE_SIZE = new RegExp(
  `${CUP_SIZE.source}|^(?:\\S+ ){0,2}(?:tencere|tepsi|kalip|kase|topf|form|blech|pot|pan|tin|dish|bowl)[a-z]*\\s*[=:]\\s*\\d`,
);

/** Lists beside the ingredients that are not eaten. */
const TOOLS =
  /^(?:tools?|equipment|utensils|special equipment|you(?:'|’)ll also need|(?:kuchen)?utensilien|zubehor|kuchengerate|gerekli (?:araclar|aletler)|kullanilan (?:araclar|aletler))$/;

/** Headings after which the steps go on. */
const GOES_ON =
  /^(?:garnish|to serve|serving|serve|servieren|anrichten|garnitur|deko(?:ration)?|servis(?:i)?|sunum(?:u)?|assembly|assemble|finish)$/;

const isIngredientsHeading = (row: Row) =>
  row.key.length <= 90 &&
  // "Skip to ingredients" is a button.
  !NOISE.test(row.key) &&
  !/^(?:schritt|step|adim)\s*\d/.test(fold(row.text)) &&
  !row.amount &&
  (INGREDIENTS_WORD.test(row.key) || INGREDIENTS_PHRASE.test(row.key)) &&
  // In running text the word means nothing; as a short line of its own it does.
  (row.heading || row.key.split(' ').length <= 5 || /[:]\s*$/.test(row.text));

/** "Zutaten für die Füllung", "Kreması için malzemeler": the ingredients of a part, not of another dish. */
const PART_OF_INGREDIENTS = new RegExp(
  '^(?:zutaten|ingredients) (?:fur (?:den|die|das|ein(?:en|e)?)|for the) (?:\\S+ )?\\S*(?:teig|fullung|belag|streusel|guss|glasur|sosse|sauce|creme|krem|topping|dressing|marinade|deko(?:ration)?|fertigstellung|boden|verzierung|dough|filling|frosting|glaze|crust|icing|garnish|syrup)$|' +
    '^(?:ic |dis |ust )?(?:kremasi|hamuru?|serbeti|sosu|uzeri|harci|dolgusu|tabani?|suslemesi|suslemek|keki|servisi?|marinesi) icin (?:gerekli )?malzemeler',
);

/** "How to prepare Espresso Martini", "So wird der Teig gemacht" say what follows even without heading tags. */
const HOW_TO = /^(?:how to (?:make|prepare)|so (?:geht|wird|gelingt))\b/;
/** "Klasik Limonata Tarifi", "Vişneli Limonata Yapımı", "Milkshake Nasıl Yapılır": the title of one dish among several. */
const NAMES_A_DISH = /^.{3,}\s(?:tarifi|yapimi|nasil (?:yapilir|hazirlanir))[?: ]*(?:\([^)]*\))?$/;
/** "Karnıyarık İçi Nasıl Hazırlanır", "Baklava Şerbeti Tarifi": a part of one. */
const NAMES_A_PART =
  /(?:^|\s)(?:ici|ic harci|harci|hamuru|sosu|kremasi|serbeti|dolgusu|tabani|marinesi|terbiyesi|glazuru) (?:tarifi|yapimi|nasil)/;
const FIRST_STEP = /^(?:schritt|step|adim)\s*1\b|^1\.\s*(?:schritt|adim)\b/;
const isStepsHeading = (row: Row) =>
  (row.key.length <= 90 &&
    STEPS_HEADING.test(row.key) &&
    !row.amount &&
    (row.heading || row.key.split(' ').length <= (HOW_TO.test(row.key) && !/[.!,:]$/.test(row.text) ? 7 : 4))) ||
  (row.heading && FIRST_STEP.test(fold(row.text)));

const FOR_A_PART = /^(?:fur (?:den|die|das|ein|eine)|for the|zum|zur)\b|\bicin$/;
/** How the name of a part ends: "For the cream cheese frosting", "Für die helle Füllung". */
const PART =
  '\\S*(?:teig|fullung|belag|streusel|guss|glasur|sosse|sauce|creme|topping|dressing|marinade|dough|filling|frosting|glaze|crust|icing|syrup|pastry|sponge|batter|buttercream|gravy|ganache)$';
const ENDS_IN_PART = new RegExp(PART);
/** "Filling:", "Für die Creme", "Şerbeti için". */
const PART_NAME = new RegExp(
  `^(?:(?:fur|for|the|den|die|das)\\s+)*${PART}|^(?:ic |ust )?(?:kremasi|hamuru?|serbeti|sosu|uzeri|harci|dolgusu|tabani?|keki)(?: icin)?$`,
);
/** "Dumplings" in "Chicken and Dumplings": one half of the dish, with ingredients of its own. */
function isNamedIn(key: string, title: string): boolean {
  const halves = fold(title).split(/\s+(?:and|with|und|mit|ve|&|\+)\s+/);
  const words = (text: string) => text.split(/[^\p{L}]+/u).filter(Boolean);
  return halves.length > 1 && halves.some((half) => words(key).every((word) => words(half).includes(word)));
}
/** "Schnitzel" and "Kartoffelsalat" in "Schnitzel mit Kartoffelsalat": one meal. "Pancakes and Waffles" are two. */
const isOneMeal = (dish: string, other: string, title: string): boolean =>
  /\s(?:with|mit|auf|on)\s/.test(fold(title)) && isNamedIn(dish, title) && isNamedIn(other, title);
/**
 * "Für den Teig", "Kekin kreması için", "Zum Bestreuen": the name of a part. "Für die Form etwas Butter" and "Sıvı yağ,
 * kızartmak için" are something to buy. When in doubt it is that: rather one line too many than one lost.
 */
export function isForAPart(text: string): boolean {
  const key = fold(text).replace(/[\s:;.,]+$/, '');
  if (!FOR_A_PART.test(key) || /[\d,:]/.test(key)) return false;
  const words = key.split(' ');
  if (/^zu[mr]$/.test(words[0]!)) return words.length === 2;
  if (words.at(-1) !== 'icin') return words.length <= 3 || ENDS_IN_PART.test(key);
  return words.length <= 3 && !isThingForUse(words.slice(0, -1));
}

/** "The glaze", "The cross"; but "The zest of a lemon" is something to buy. */
export const ONLY_THE_PART =
  /^the (?!zest|juice|rind|peel)\S+(?: (?:dough|filling|topping|sauce|dressing|icing|frosting|glaze|crust))?:?$/i;

/** "Filling", "Pizza dough", "For the meatballs": over a list of its own, a part of the dish above it. */
const namesAPart = (row: Row): boolean =>
  PART_NAME.test(row.key) || isForAPart(row.key) || (row.key.split(' ').length <= 3 && ENDS_IN_PART.test(row.key));

/** "Für den Teig", "Kreması için", "For the sauce", "Üzeri:", or any short heading. */
function isGroup(row: Row): boolean {
  if (row.amount || row.key.length > 70 || !row.key) return false;
  return row.heading || isForAPart(row.key);
}

const isSentence = (row: Row) => row.core.length >= 90 || (row.core.length >= 45 && /[.!?]["”’)]?$/.test(row.text));

// --------------------------------------------------------------- structure --

function ancestors(el: El): El[] {
  const list: El[] = [];
  for (let up: El | null = el; up; up = up.parent) list.push(up);
  return list;
}

/** The smallest element that holds both. */
function common(a: El, b: El): El {
  const above = new Set(ancestors(a));
  return ancestors(b).find((el) => above.has(el))!;
}

const inside = (el: El, box: El) => ancestors(el).includes(box);

/** The list a line is an item of, or null. */
function listOf(el: El): El | null {
  let up: El | null = el;
  for (let n = 0; up && n < 5; n++, up = up.parent) {
    if (up.tag === 'ul' || up.tag === 'ol') return up;
  }
  return null;
}

/** The table a line is a row of, or null. */
const tableOf = (row: Row): El | null =>
  row.tag === 'tr' ? (ancestors(row.el).find((el) => el.tag === 'table') ?? null) : null;
/** "Zutat | Menge" */
const TABLE_HEAD = /^(?:zutat(?:en)?|malzeme(?:ler)?|ingredients?|menge|miktar|amount|quantity|einheit)(?:\s|$)/;

// ----------------------------------------------------------------- reading --

interface Found {
  start: number;
  /** Index of the row after the last one used for the ingredients. */
  end: number;
  ingredients: string[];
  groups: { at: number; name: string }[];
  amounts: number;
}

/** Only a number and maybe a unit: the name is in the next cell of a grid. */
function isAmountOnly(text: string): boolean {
  const amount = parseQuantity(text);
  if (!amount) return false;
  // "1 Zehe(n)", "2 mittelgroße(n)" and the name in a box of its own.
  const unit = amount.rest.replace(/\((?:e?n|[ers])\)$/, '').replace(/\.$/, '');
  return (
    unit === '' ||
    UNIT_ALIASES[unit.toLowerCase()] !== undefined ||
    UNIT_ALIASES[unit.toLocaleLowerCase('tr')] !== undefined ||
    /^(?:pck|päckchen|paket|msp|stk|çorba kaşığı|çay bardağı|k[aâ]se|kepçe|top|baş|kök|poşet|şişe|kavanoz|becher|glas|gläser|würfel|packung|pckg?|knolle)$/i.test(
      unit,
    ) ||
    /^(?:kleine?|(?:mittel)?große?|mittlere?|small|medium|large|küçük|orta(?: boy)?|büyük|iri)$/i.test(unit)
  );
}

const cellsOf = (row: El): string[] =>
  row.children
    .flatMap((cell) =>
      typeof cell === 'string'
        ? []
        : [
            textLines(cell)
              .map(({ text }) => text)
              .join(' '),
          ],
    )
    .filter(Boolean);
/** "4 adet/900 gr", "2 EL (30 g)": the same amount said twice. */
const SAID_TWICE = /^([^/(]*[^/(\s])\s*(?:\/\s*(\d[^/()]*)|\(\s*(\d[^()]*)\))$/;
const isAmountCell = (cell: string): boolean => {
  const bare = cell.replace(/^(?:ca\.?|etwa|yaklaşık)\s+/i, '');
  const twice = SAID_TWICE.exec(bare);
  return twice ? isAmountOnly(twice[1]!) && isAmountOnly((twice[2] ?? twice[3])!.trim()) : isAmountOnly(bare);
};
/** "38 %", "1,8 % – 2 %": what bakers count from the flour, and nobody weighs. */
const isShare = (cell: string) => /^\d+(?:[.,]\d+)?\s*%(?:\s*[-–]\s*\d+(?:[.,]\d+)?\s*%)?$/.test(cell);

/** "00 flour | 250 g": both cells begin with a number, and still it is one ingredient. */
function isOneIngredient(row: El): boolean {
  const cells = cellsOf(row).filter((cell) => !isShare(cell));
  return cells.length === 2 && cells.filter(isAmountCell).length === 1;
}

/** A row of a table that names the ingredient first ("Mehl Type 405 | 250 g"): the amount goes to the front. */
function amountToFront(line: Line): Line {
  if (line.tag !== 'tr') return line;
  const all = cellsOf(line.el);
  const cells = all.filter((cell) => !isShare(cell));
  const at = cells.findIndex(isAmountCell);
  if (at < 1) return cells.length < all.length && cells.length > 0 ? { ...line, text: cells.join(' ') } : line;
  const amount = cells
    .splice(at, 1)[0]!
    .replace(SAID_TWICE, (_, one, slash, brackets) => `${one} (${slash ?? brackets})`);
  // "Eier | 3 | Stück"
  const unit = cells[at] && isAmountOnly(`1 ${cells[at]}`) ? cells.splice(at, 1) : [];
  return { ...line, text: [amount, ...unit, ...cells].join(' ') };
}

/** "Mehl – 250 g", "Un 2 su bardağı": the amount stands behind the name. Not "Eiweiß 12 g": that is a table of nutrients. */
const NUTRIENT =
  /(?:^|\s)(?:proteine?|eiweis+|karbonhidrat|kohlenhydrate?|carb(?:ohydrate)?s?|kalori(?:en)?|calories|kcal|kj|energie|energy|enerji|ballaststoffe?|fib(?:er|re)|lif|(?:total |saturated )?fat|fett(?:e|sauren)?|yag|doymus yag|gesattigte|sodium|natrium|sodyum|kolesterol|cholesterol|cholesterin|sugars?|zucker|seker|salz|vitamin)(?:$|\s)/;
const amountBehind = (row: Row) =>
  !row.amount && row.text.length <= 80 && !/[.!?]$/.test(row.text) && parseIngredient(row.text).qty !== null;

/** "Vollsauer", "Mürbeteig": a few words, and no sentence. */
const isPlainName = (row: Row): boolean =>
  !row.amount &&
  row.text.length <= 40 &&
  row.key.split(' ').length <= 4 &&
  /^\p{Lu}/u.test(row.text) &&
  !/[.!?]$/.test(row.text) &&
  !END.test(row.key) &&
  !isStepsHeading(row);
/** An item with an amount in a list or a table. */
const isListed = (row: Row | undefined): boolean =>
  row !== undefined && row.amount && (listOf(row.el) ?? tableOf(row)) !== null;

function readIngredients(rows: readonly Row[], start: number, headed: boolean): Found {
  const found: Found = { start, end: start, ingredients: [], groups: [], amounts: 0 };
  let junk = 0;
  let list: El | null = null;
  const add = (text: string, i: number) => {
    found.ingredients.push(text);
    found.end = i + 1;
  };
  const opening = rows.slice(start, start + 4);
  const behind = headed && opening.filter((row) => amountBehind(row) && !NUTRIENT.test(row.key)).length >= 2;
  for (let i = start; i < rows.length; i++) {
    const row = rows[i]!;
    if (
      NOISE.test(row.key) ||
      row.tag === 'button' ||
      (row.tag === 'label' && !row.amount && found.ingredients.length === 0)
    )
      continue;
    if (isStepsHeading(row) || (row.text.length > 40 && STEPS_INLINE.test(fold(row.text)))) break;
    if (found.ingredients.length > 0 && END.test(row.key)) break;
    if (TOOLS.test(row.key)) {
      if (found.ingredients.length > 0) break;
      continue;
    }
    // "Für 8-12 Stück" as the first item.
    if (/^(?:fur|ergibt|makes|serves) \d/.test(row.key) && (ONLY_A_YIELD.test(row.key) || SAYS_THE_YIELD.test(row.key)))
      continue;

    if (row.text.length <= 60 && SAYS_THE_SIZE.test(fold(row.text))) continue;
    if (/^\([^()]{3,40}\)$/.test(row.text) || ONLY_THE_PART.test(row.text)) {
      const name = row.text.replace(/^\(|\)$/g, '');
      if (
        rows[i + 1]?.amount &&
        (ONLY_THE_PART.test(name) || INGREDIENTS_WORD.test(row.key) || namesAPart(toRow({ ...row, text: name })))
      ) {
        found.groups.push({ at: found.ingredients.length, name });
        continue;
      }
    }

    const itemOf = listOf(row.el) ?? tableOf(row);
    if (itemOf?.tag === 'table' && TABLE_HEAD.test(row.key)) continue;
    const sameList =
      itemOf !== null &&
      (list
        ? itemOf === list || itemOf.parent === list.parent || (itemOf.tag === 'table' && list.tag === 'table')
        : found.ingredients.length === 0);
    const plainItem = itemOf !== null && itemOf === list && !/[:;]$/.test(row.text) && !isForAPart(row.key);
    if (isGroup(row) && !plainItem) {
      // A heading belongs to the list only when more ingredients follow it.
      const next = rows.slice(i + 1, i + 6).filter((r) => !NOISE.test(r.key));
      const more =
        next[0]?.amount ||
        next[1]?.amount ||
        (next[0] && listOf(next[0].el) && !isSentence(next[0]) && !isStepsHeading(next[0]));
      // "Servis için: limon, marul": what belongs to a part needs no amounts.
      const loose =
        found.ingredients.length > 0 &&
        FOR_A_PART.test(row.key) &&
        next[0] !== undefined &&
        !next[0].heading &&
        next[0].text.length <= 60 &&
        !isSentence(next[0]) &&
        !isStepsHeading(next[0]) &&
        !END.test(next[0].key);
      if (
        (more || loose) &&
        (found.ingredients.length === 0 || !isIngredientsHeading(row) || row.key.split(' ').length > 1)
      ) {
        if (found.groups.at(-1)?.at === found.ingredients.length) found.groups.pop();
        // "Malzemeler" right under "İçindekiler" names nothing.
        if (!isIngredientsHeading(row) || row.key.split(' ').length > 1)
          found.groups.push({ at: found.ingredients.length, name: row.text.replace(/\s*[:;,]\s*$/, '') });
        continue;
      }
      if (found.ingredients.length > 0 || ++junk > 6) break;
      continue;
    }

    // "1 tatlı kaşığı salçayı … kavurun." starts with an amount and is a step all the same.
    const step =
      isSentence(row) &&
      !(sameList && found.ingredients.length > 0) &&
      (row.core.length > 110 || /[.!]$/.test(row.text));
    if (!step && (row.amount || (behind && amountBehind(row)))) {
      add(row.text, i);
      found.amounts++;
      list ??= itemOf;
      continue;
    }
    const previous = found.ingredients.at(-1);
    if (previous !== undefined && isAmountOnly(previous) && !isSentence(row)) {
      found.ingredients[found.ingredients.length - 1] = `${previous} ${row.text}`;
      found.end = i + 1;
      continue;
    }
    // Without an amount ("Tuz, karabiber"): an item of the same list, or a short line among other ingredients.
    if (sameList && row.core.length <= 140 && !(isSentence(row) && /[.!]$/.test(row.text))) {
      add(row.text, i);
      list ??= itemOf;
      continue;
    }
    if (
      found.ingredients.length > 0 &&
      list === null &&
      itemOf === null &&
      row.text.length <= 100 &&
      !/[.!?]$/.test(row.text)
    ) {
      add(row.text, i);
      continue;
    }
    // "Vollsauer" as a paragraph between two lists with amounts names the second one.
    if (list && itemOf === null && isPlainName(row) && [rows[i + 1], rows[i + 2]].every(isListed)) {
      found.groups.push({ at: found.ingredients.length, name: row.text });
      list = listOf(rows[i + 1]!.el) ?? tableOf(rows[i + 1]!);
      continue;
    }
    if (found.ingredients.length > 0 || ++junk > 6) break;
  }
  // "Tost ekmeği, Kaşar peyniri, Domates": a list under its heading, and right behind it the steps.
  if (headed && found.ingredients.length >= 2 && found.amounts === 0 && list)
    if (rows.slice(found.end, found.end + 3).some(isStepsStart)) return { ...found, amounts: 1 };
  if (found.ingredients.length >= 2 || !headed) return found;

  // No amounts anywhere ("Hazır kahve", "Şeker", "Süt"): everything between the two headings, if it is all short.
  const between: string[] = [];
  for (let i = start; i < Math.min(rows.length, start + 40); i++) {
    const row = rows[i]!;
    if (NOISE.test(row.key) || row.tag === 'button' || row.tag === 'label') continue;
    if (isStepsHeading(row))
      return between.length >= 2 ? { ...found, end: i, ingredients: between, groups: [], amounts: 1 } : found;
    if (row.text.length > 80 || isSentence(row) || row.heading) break;
    between.push(row.text);
  }
  return found;
}

/** A step without its bullet and number. "1.5 Liter" and "10 - 15 Minuten" begin with an amount, "4- 6 bardak su" does not. */
const stepText = (text: string) =>
  text
    .replace(BULLET, '')
    .replace(
      /^(?:(?:adım|schritt|step)\s*\d{1,2}\s*[.):–-]?|\d{1,2}(?:\s*[.):](?!\d)|[-–]\s|\s+[-–]\s(?!\s*\d)))\s*/i,
      '',
    )
    .trim();

/** "Çilekli Limonata Tarifi", a line about it, "Malzemeler": a heading with ingredients of its own is the next dish. */
function isNextDish(rows: readonly Row[], i: number): boolean {
  const row = rows[i]!;
  // "2- Evde Salep Yapımı" is a number and a dish, not an amount.
  if (!row.heading || (row.amount && !NUMBERED.test(fold(row.text))) || ONLY_STEPS.test(row.key)) return false;
  let seen = 0;
  for (let j = i + 1; j < rows.length && seen < 3; j++) {
    if (NOISE.test(rows[j]!.key)) continue;
    if (isIngredientsHeading(rows[j]!)) return true;
    seen++;
  }
  return false;
}

/** The heading over the steps: soon after the ingredients, or further down if it is a real heading. */
function findStepsHeading(rows: readonly Row[], from: number): { at: number; first: string } | null {
  let found: { at: number; first: string } | null = null;
  let named: { at: number; first: string } | null = null;
  for (let j = from; j < Math.min(rows.length, from + 80); j++) {
    const row = rows[j]!;
    if (found && j > found.at + 10) break;
    if (isIngredientsHeading(row) && j > from) break;
    if (isStepsHeading(row) && DISH_TARIFI.test(row.key)) {
      // Good enough only right under the ingredients, with the steps right under it.
      if (j < from + 4 && !isLink(row) && rows[j + 1] && isSentence(rows[j + 1]!)) named ??= { at: j, first: '' };
      continue;
    }
    if (isStepsHeading(row) && (j < from + 12 || HEADING_TAG.test(row.tag))) {
      // The steps came without a heading, and this one already names the next dish.
      if (!found && rows.slice(from, j).some(isSentence) && isNextDish(rows, j)) break;
      // "How to make" and, a line or two later, "Method": the inner one holds the steps.
      if (!found || !FIRST_STEP.test(fold(row.text))) found = { at: j, first: '' };
      continue;
    }
    if (!found && j < from + 12 && row.text.length > 30 && STEPS_INLINE.test(fold(row.text))) {
      return { at: j, first: row.text.slice(row.text.search(/[:;–-]/) + 1) };
    }
    // Real steps have begun under the heading found.
    const over = found ?? named;
    if (over && (isSentence(row) || (isShortStep(row) && !HOW_TO.test(rows[over.at]!.key)))) break;
  }
  return found ?? named;
}

/** "Unu eleyin.", "Whisk the cream" as an item: short, and an order all the same. */
const isShortStep = (row: Row): boolean =>
  !row.heading && !row.amount && (listOf(row.el) !== null || /[.!]$/.test(row.text)) && commands(row.text) > 0;

/** 2 for an h2; a bold line is less than any heading tag. */
const levelOf = (row: Row) => (/^h[1-6]$/.test(row.tag) ? Number(row.tag[1]) : 9);

/** An order in a list: "Die Linsen waschen und hinzugeben." */
const isStepItem = (row: Row | undefined): row is Row =>
  row !== undefined && listOf(row.el) !== null && row.core.length >= 25 && !row.amount && commands(row.text) > 0;

/** "Vanilla sauce: Warm the milk with the vanilla. Beat in the yolks, and stir until …" */
const isLabelledStep = (row: Row): boolean =>
  /^\p{Lu}[\p{L}' ]{2,40}:\s+\p{Lu}/u.test(row.text) && isSentence(row) && !row.amount && commands(row.text) >= 2;

const isStepsStart = (row: Row) => isStepsHeading(row) && !DISH_TARIFI.test(row.key);
const NEXT_STEP = new WeakMap<readonly Row[], number[]>();

/** The next line that is a step or announces the steps. Looked up once a page, for a page may hold hundreds of lists. */
function nextStep(rows: readonly Row[], from: number): number {
  let next = NEXT_STEP.get(rows);
  if (!next) {
    next = new Array<number>(rows.length + 1).fill(rows.length);
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]!;
      next[i] = isStepsStart(row) || STEPS_INLINE.test(fold(row.text)) || isStepItem(row) ? i : next[i + 1]!;
    }
    NEXT_STEP.set(rows, next);
  }
  return next[from] ?? rows.length;
}

/**
 * "Zubereitung", the steps, and only then "Zutaten". What stands between the name of a dish and the name of the next one
 * belongs to it: when no steps follow the ingredients in there, those above them are its own, not the next dish's below.
 */
function stepsAbove(
  rows: readonly Row[],
  used: number,
  start: number,
  end: number,
): { dish: Row | null; steps: string[]; notes: string[] } | null {
  let top = start - 1;
  while (top >= used && levelOf(rows[top]!) >= Math.min(levelOf(rows[start]!), 7)) top--;
  const dish = top >= used ? rows[top]! : null;
  const step = nextStep(rows, end);
  const isAnother = (row: Row | undefined) =>
    dish !== null && row !== undefined && levelOf(row) <= levelOf(dish) && !ONLY_STEPS.test(row.key);
  let next = dish ? end : step;
  while (next < step && !isAnother(rows[next])) next++;
  // Its steps stand below, before another dish begins.
  if (step < rows.length && next === step && !isAnother(rows[step])) return null;

  const part = rows.slice(Math.max(top + 1, used, start - 40), start);
  for (let at = 0; at < part.length; at++) {
    const isLast = at === part.length - 1;
    if (!isStepsStart(part[at]!) && !(isStepItem(part[at]) && (isLast || isStepItem(part[at + 1])))) continue;
    const { steps, notes } = readSteps(part, at);
    if (steps.some((step) => commands(step) > 0)) return { dish, steps, notes };
  }
  // "Vanilla sauce: Warm the milk. Beat in the yolks …": no heading over the method, but one in front of it.
  const first = step < rows.length ? -1 : part.findIndex(isLabelledStep);
  if (first < 0) return null;
  const { steps, notes } = readSteps(part, first);
  return { dish, steps, notes };
}

/** 2 in "Schritt 2 – Sahne vermengen"; NaN without a number. */
const stepNumber = (row: Row) => Number(/^(?:(?:schritt|step|adim)\s*)?(\d{1,2})\b/.exec(fold(row.text))?.[1] ?? NaN);

/** 3 in "3. Irish Coffee", for pages that number their dishes; NaN without a number. */
const numberOf = (row: Row) =>
  HEADING_TAG.test(row.tag) ? Number(/^(\d{1,2})\s*[.)]/.exec(row.text)?.[1] ?? NaN) : NaN;

/** "Not:", "Püf noktaları", "Tipps": what follows is worth keeping, but it is no step. */
const NOTES =
  /^(?:not(?:lar)?|onemli not|(?:.{0,40} )?puf nokta(?:si|lari)|ipucu|ipuclari|servis onerisi|servis onerileri|notes?|(?:mein |unser )?tipps?|tip|tips(?: .{0,30})?|serving suggestions?|hinweise?|anmerkung(?:en)?|serviervorschlag)$/;
/** The line is only the name of such a part. */
export const isNotesHeading = (text: string): boolean =>
  NOTES.test(
    fold(text.replace(BULLET, ''))
      .replace(/[\s:.!]+$/, '')
      .trim(),
  );
const TEMPERATURE = /\d\s*(?:°|degrees?\b|grad\b|derece)/;
const NOTE_INLINE =
  /^(?:not(?:lar)?|puf nokta(?:si|lari)|ipucu|notes?|(?:mein |unser )?tipp|tip|hinweis|anmerkung)\s*:\s*(?=\S)/;

function readNotes(rows: readonly Row[], at: number, box: El | null): string[] {
  const row = rows[at];
  if (!row) return [];
  if (NOTE_INLINE.test(fold(row.text))) return [row.text];
  if (!NOTES.test(row.key)) return [];
  const notes: string[] = [];
  let length = 0;
  for (let i = at + 1; i < rows.length && notes.length < 8 && length < 900; i++) {
    const next = rows[i]!;
    if (NOISE.test(next.key) || next.tag === 'button') continue;
    if (next.heading || END.test(next.key) || (box && !inside(next.el, box))) break;
    notes.push(stepText(next.text));
    length += next.text.length;
  }
  return notes;
}

/** What stands under a method and is none: "Freezing", "What to serve with it", "Besin değerleri". */
const AFTER_THE_METHOD =
  /stor(?:e|age|ing)|freez|keep|reheat|leftover|serving|serve with|tips?\b|note|variation|variant|substitut|swap|faq|question|nutrition|equipment|shop|source|credit|history|about|video|more|other|recipe|comment|why|what|which|sakla|muhafaza|dondur|oneri|servis|puf|\bnot|besin|kalori|neden|hangi|nedir|tarif|yorum|benzer|aufbewahr|lager|einfrier|haltbar|tipp|hinweis|nahrwert|warum|\bwas\b|welche|mehr|beilage|dazu passt|rezept|kommentar|\?$/;
/** "Make the dough", "Krema", "First rise" over the paragraphs of one method: a few words, below its heading in rank. */
const isPartOfMethod = (row: Row, method: Row | null): boolean =>
  method !== null &&
  row.key.split(' ').length <= 5 &&
  !AFTER_THE_METHOD.test(row.key) &&
  // "Galeta Unlu Poğaça" is the next dish, "Make the pizza dough" and "Pizza sauce" are not.
  (!DISH.test(row.key) || namesAPart(row) || commands(row.text) > 0) &&
  (levelOf(row) > levelOf(method) || (levelOf(row) === 9 && method.tag === row.tag));

function readSteps(
  rows: readonly Row[],
  from: number,
  dish: Row | null = null,
): { steps: string[]; notes: string[]; end: number } {
  const steps: string[] = [];
  const notes: string[] = [];
  const heading = findStepsHeading(rows, from);
  let headingRow = heading ? rows[heading.at]! : null;
  if (heading?.first) steps.push(stepText(heading.first));

  let box: El | null = null;
  let list: El | null = null;
  /** In the same list, or in the next one: some editors put every step into a list of its own. */
  const isBeside = (row: Row) => {
    const own = listOf(row.el);
    return list !== null && own !== null && (own === list || own.parent === list.parent);
  };
  let i = heading ? heading.at + 1 : from;
  const settle = (row: Row) => {
    list = listOf(row.el);
    if (!headingRow) return;
    box = common(headingRow.el, row.el);
    // Heading and first step share a paragraph: the steps go on in the next ones.
    while (
      box.parent &&
      box.tag !== 'pre' &&
      (box.tag === 'p' || box.tag === 'li' || HEADING_TAG.test(box.tag) || box === row.el)
    )
      box = box.parent;
  };
  if (!heading) {
    // No heading over the steps: a list of sentences close by is them, not the stray paragraph before it. It has to
    // come before the amounts of the next dish.
    let until = from + 1;
    while (until < Math.min(rows.length, from + 8) && !isNextPart(rows, until)) until++;
    const at = rows.slice(from, until).findIndex(
      (row, n) =>
        listOf(row.el) !== null &&
        isSentence(row) &&
        // "Etwa 20 Stunden gehen lassen, bis …" is an order all the same.
        (!row.amount || commands(row.text) > 0) &&
        [rows[from + n + 1], rows[from + n - 1]].some((next) => !next || listOf(next.el) === listOf(row.el)),
    );
    if (at >= 0) {
      i = from + at;
      list = listOf(rows[i]!.el);
      // The first step of the list may be a short one, "Rotwein und Gewürze erhitzen.", or begin with an amount.
      const isStep = (row: Row) =>
        isSentence(row) || (!row.amount && (listOf(row.el) === list || commands(row.text) > 0));
      while (i > from && isBeside(rows[i - 1]!) && isStep(rows[i - 1]!)) i--;
    }
  }
  for (; i < rows.length; i++) {
    const row = rows[i]!;
    if (NOISE.test(row.key) || STEP_LABEL.test(row.key) || row.tag === 'button' || row.tag === 'label' || !row.key)
      continue;
    const itemOf = listOf(row.el);
    if (isIngredientsHeading(row)) break;
    // Without a heading over the steps, the next heading of the same rank is the next dish.
    if (!heading && dish && HEADING_TAG.test(row.tag) && HEADING_TAG.test(dish.tag) && levelOf(row) <= levelOf(dish))
      break;
    if (
      steps.length > 0 &&
      (isNextDish(rows, i) || (dish && row.tag === dish.tag && numberOf(row) === numberOf(dish) + 1))
    )
      break;
    // Amounts again, line after line: the next part of the recipe has begun.
    if (steps.length > 0 && isNextPart(rows, i)) break;
    if (END.test(row.key)) {
      // "Tipp: …" between two steps of the same list is not the end of them.
      const next = rows[i + 1];
      // "NOTE: cut a slit." and then "Cook in a 350 degree F oven": the baking must not get lost.
      const baking =
        next !== undefined &&
        !next.heading &&
        !END.test(next.key) &&
        NOTE_INLINE.test(fold(row.text)) &&
        TEMPERATURE.test(fold(next.text));
      const later = baking || rows.slice(i + 1, i + 3).some((other) => list !== null && listOf(other.el) === list);
      if (!later) break;
      notes.push(stepText(row.text));
      continue;
    }
    if (headingRow && row.heading && row.tag === headingRow.tag && stepNumber(row) === stepNumber(headingRow) + 1) {
      // "Schritt 2 – …" after "Schritt 1 – …" goes on, however deep the page nests its boxes.
      headingRow = row;
      box = list = null;
    }
    // A button of the site between two steps, each in a box of its own.
    if (box && !inside(row.el, box) && !row.heading && isLink(row) && rows[i + 1] && !isLink(rows[i + 1]!)) continue;
    if (box && !inside(row.el, box)) {
      // Every step in a box of its own: go on as long as the next box is a neighbour and holds a sentence.
      const wider = common(box, row.el);
      const near = ancestors(box).indexOf(wider) <= 2 && ancestors(row.el).indexOf(wider) <= 5;
      const part =
        row.heading &&
        (isStepsHeading(row) || NUMBERED.test(fold(row.text)) || /:$/.test(row.text)) &&
        rows[i + 1] !== undefined &&
        isSentence(rows[i + 1]!);
      if (!near || !(part || (isSentence(row) && /[.!)]$/.test(row.text)))) break;
      box = wider;
    }
    if (steps.length > 0 && isStepsHeading(row) && row.heading) {
      // "Hazırlanışı" in bold, its steps, then a real heading "Saf Salep Nasıl Yapılır?": the next dish.
      if (
        headingRow &&
        !HEADING_TAG.test(headingRow.tag) &&
        HEADING_TAG.test(row.tag) &&
        NAMES_A_DISH.test(row.key) &&
        !NAMES_A_PART.test(row.key)
      )
        break;
      if (DISH_TARIFI.test(row.key)) break;
      continue;
    }
    if (steps.length > 1 && isRemark(row)) break;
    if (ONLY_A_TIME.test(fold(row.text)) || SAYS_THE_YIELD.test(fold(row.text)) || ONLY_A_YIELD.test(row.key)) continue;
    if (READY_IN.test(row.key) || /^(?:menge|portionen|personen|porsiyon|servings?|yields?)$/.test(row.key)) continue;

    const numbered = NUMBERED.test(fold(row.text));
    // "You can bake it in two ways:" is a sentence, not the name of a part.
    const announces =
      !HEADING_TAG.test(row.tag) &&
      !row.bold &&
      row.key.split(' ').length >= 6 &&
      !/\b(?:steps?|recipe|ingredients|schritte?n?|anleitung|rezept|zutaten|adim\w*|tarif\w*|malzeme\w*)\b/.test(
        row.key,
      );
    if (row.heading && !numbered && !announces && row.text.length <= 90 && !(row.bold && itemOf)) {
      const next = rows[i + 1];
      // A part's name before more steps of the same kind stays out; anything else ends the recipe.
      const goesOn =
        next &&
        !next.heading &&
        !END.test(next.key) &&
        (GOES_ON.test(row.key) ||
          (list ? listOf(next.el) !== null : /:\s*$/.test(row.text)) ||
          (isPartOfMethod(row, headingRow) && commands(next.text) > 0));
      if (steps.length === 0 || goesOn) continue;
      break;
    }
    if (row.heading && numbered && HEADING_TAG.test(row.tag)) {
      // "Schritt 2 – Sahne vermengen" over a paragraph of its own.
      const next = rows[i + 1];
      if (next && !next.heading) continue;
    }
    if (steps.length > 0 && list && itemOf === null) {
      // One stray line (a caption, an advertisement) between two items of a list.
      const next = rows[i + 1];
      if (next && listOf(next.el) === list) continue;
      if (rows[i - 1] && GOES_ON.test(rows[i - 1]!.key)) {
        steps.push(stepText(row.text));
        continue;
      }
      break;
    }
    if (!heading && steps.length === 0 && !isSentence(row) && !isBeside(row)) {
      if (i - from > 4) break;
      continue;
    }
    if (row.text.length < 4) continue;
    if (isLink(row)) continue;
    if (!box && !list) settle(row);
    // Pages that carry a phone and a desktop version say everything twice.
    const text = stepText(row.text);
    if (!steps.includes(text)) steps.push(text);
  }
  notes.push(...readNotes(rows, i, box?.parent ?? null));
  // A name at the very end belongs to the first comment.
  if (steps.length > 1 && /^\p{Lu}\p{L}+(?: \p{Lu}[\p{L}.]*)?$/u.test(steps.at(-1)!) && commands(steps.at(-1)!) === 0)
    steps.pop();
  return { steps: steps.filter(Boolean), notes, end: i };
}

/** "Petra: Ich nehme immer mehr Butter": a reader, under pages that put no heading over their comments. */
function isRemark(row: Row): boolean {
  const name = /^(\p{Lu}[\p{L}.]*(?: \p{Lu}\.)?)\s?:\s+\S/u.exec(row.text)?.[1];
  // "Teig: Ich verrühre zuerst …" is the author, not a reader called Teig.
  return (
    name !== undefined &&
    /\b(?:ich|bei mir|mein|meine|i|i'm|i’m|i've|i’ve|my|ben|bence|bana|benim)\b/.test(fold(row.text)) &&
    ![COMPONENT_WORD, DISH, FOOD_WORD].some((words) => words.test(fold(name)))
  );
}

const LINKS = new WeakMap<El, ReadonlySet<string>>();

/** The keys of all links in an element. Looked up once, for hundreds of lines may share one element. */
function linksIn(el: El): ReadonlySet<string> {
  let links = LINKS.get(el);
  if (!links) {
    const keys = new Set<string>();
    walk(el, (inner) => {
      if (inner.tag !== 'a') return;
      const text = textLines(inner).map((line) => line.text);
      keys.add(keyOf(text.join(' ')));
    });
    LINKS.set(el, (links = keys));
  }
  return links;
}

const ONLY_LINKS = new WeakMap<El, boolean>();

/** "Deutsch  Hausmannskost  Kochbuch": nothing but links, two or more of them. */
function isRowOfLinks(el: El): boolean {
  let only = ONLY_LINKS.get(el);
  if (only === undefined) {
    let links = 0;
    let outside = '';
    const look = (inner: El) => {
      for (const child of inner.children) {
        if (typeof child === 'string') outside += child;
        else if (child.tag === 'a') links++;
        else look(child);
      }
    };
    look(el);
    only = links > 1 && !/[\p{L}\d]/u.test(outside.replace(/&[#\w]+;/g, ''));
    ONLY_LINKS.set(el, only);
  }
  return only;
}

/** The whole line is a link: another article the site wants read, never a step. */
const isLink = (row: Row): boolean =>
  ancestors(row.el)
    .slice(0, 4)
    .some((el) => el.tag === 'a') ||
  linksIn(row.el).has(row.key) ||
  isRowOfLinks(row.el);

/** At this row (or under the part's name in it) three or more short lines with amounts follow each other. */
function isNextPart(rows: readonly Row[], i: number): boolean {
  const at = isGroup(rows[i]!) && !rows[i]!.amount ? i + 1 : i;
  let amounts = 0;
  for (const row of rows.slice(at, at + 4))
    if (row.amount && !isSentence(row) && row.text.length <= 80 && measured(row.text)) amounts++;
  return rows[at]?.amount === true && amounts >= 3;
}

/** A known unit, or a number and a plain word ("3 yumurta"): not a date, a price or a version. */
const measured = (text: string) => parseIngredient(text).unit !== null || /^\d+ \p{L}{3,}/u.test(text);

/** Measured in something a kitchen has: grams, cups, spoons, slices. */
const hasUnit = (text: string) => parseIngredient(text).unit !== null;

/** "2 kg potatoes for £1.50", "1 su bardağı un = 120 gr": amounts that nobody is to put into a bowl. */
const NOT_TO_COOK = /[£€$₺]\s?\d|\d\s?[£€$₺]|\S\s+\d[\d.,]*\s?(?:tl|lira|euro)$|\s(?:=|≈|entspricht|esittir|equals)\s/;

/** A run of lines that start with amounts, for pages without a heading over the ingredients. */
function denseRuns(rows: readonly Row[]): number[] {
  const starts: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]!.amount) continue;
    let amounts = 0;
    let j = i;
    let gap = 0;
    for (; j < rows.length && gap <= 1; j++) {
      const row = rows[j]!;
      if (row.amount && !isSentence(row)) {
        amounts++;
        gap = 0;
      } else gap++;
    }
    // Numbered headlines and version tables have numbers but no units; prices, nutrients and a shop's menu have both.
    const run = rows.slice(i, j).filter((row) => row.amount);
    const other = run.filter((row) => NUTRIENT.test(row.key) || NOT_TO_COOK.test(fold(row.text)) || isLink(row)).length;
    if (amounts >= 3 && other * 2 < run.length && run.filter((row) => hasUnit(row.text)).length >= 2) starts.push(i);
    i = j - 1;
  }
  return starts;
}

// ------------------------------------------------------- servings and times --

const COUNT_WORDS: Readonly<Record<string, number>> = {
  bir: 1,
  iki: 2,
  uc: 3,
  dort: 4,
  bes: 5,
  alti: 6,
  sekiz: 8,
  on: 10,
  'on iki': 12,
  ein: 1,
  eine: 1,
  einen: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  funf: 5,
  sechs: 6,
  acht: 8,
  zehn: 10,
  zwolf: 12,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  eight: 8,
  ten: 10,
  twelve: 12,
};
/** A number of people or pieces, in folded text; countOf turns it into one. */
export const COUNT = `(\\d{1,3}|(?:${Object.keys(COUNT_WORDS).join('|')})(?![a-z]))`;
/** "Depending on portion size", "on serving plates": the Turkish ten is an English word, too. */
export const NOT_TEN = '(?!on\\s+(?:portion|person|people|serving|slice|piece|muffin|cookie|glass))';
export const countOf = (said: string | undefined): number => (said ? (COUNT_WORDS[said] ?? Number(said)) : 0);
/** "Kişilik: 4", "Serves: 3": a label and its number, which counts wherever it stands on the page. */
const SERVINGS_LABEL = new RegExp(
  `^(?:kac kisilik|kisilik|kisi sayisi|porsiyon(?: sayisi)?|(?:anzahl )?(?:der )?portionen|personen|serves|servings?|yields?)\\s*:\\s*${COUNT}\\b`,
);
const SERVINGS = [
  SERVINGS_LABEL,
  new RegExp(`\\b${COUNT}(?:\\s*(?:-|–|ila|veya|bis|to|oder)\\s*\\d+)?\\s*(?:kisilik|kisi\\b|porsiyon|kisiye)`),
  new RegExp(
    `\\b${NOT_TEN}${COUNT}(?:\\s*(?:-|–|bis|oder)\\s*\\d+)?\\s*(?:portion(?:en)?|person(?:en)?|stucke?|muffins|glaser|platzchen)\\b`,
  ),
  new RegExp(`\\b(?:serves|servings?|makes|yields?)\\s*:?\\s*(?:about\\s+|approx\\.?\\s+)?${COUNT}\\b`),
  new RegExp(`\\b${NOT_TEN}${COUNT}(?:\\s*(?:-|–|to|or)\\s*\\d+)?\\s*(?:servings?|people|portions)\\b`),
];

/** "5-6 dozen", read on from behind the 5. */
const DOZEN = /^(?:\s*(?:-|–|to|bis|or|oder)\s*\d+)?\s*(?:dozen|dutzend|duzine)/;

function readServings(rows: readonly Row[], patterns: readonly RegExp[] = SERVINGS): number | null {
  for (const pattern of patterns) {
    for (const row of rows) {
      if (row.text.length > 160) continue;
      const said = fold(row.text);
      const m = pattern.exec(said);
      if (m) {
        const dozens = DOZEN.test(said.slice(m.index + m[0].indexOf(m[1]!) + m[1]!.length));
        const n = (COUNT_WORDS[m[1]!] ?? Number(m[1])) * (dozens ? 12 : 1);
        if (n > 0 && n <= 100) return n;
      }
    }
  }
  return null;
}

/** "24 adet" on a line of its own next to the times, "12 dilim", "Yaklaşık 24 adet kurabiye için": so many come out. */
const PIECES =
  /^(?:(?:yaklasik|toplam|etwa|about|ca\.?) )?(\d{1,3}) ?(?:adet|tane|stucke?|pieces|(dilim|slices|(?:adet|tane) (?:\S+ ){0,2}icin))$/;

function pieces(above: readonly Row[], all: readonly Row[]): number | null {
  const isTime = (row: Row | undefined) => row !== undefined && NAMES_A_TIME.test(row.key);
  for (const rows of [above, all])
    for (const [i, row] of rows.entries()) {
      const said = PIECES.exec(row.key);
      if (said && ((rows === above && said[2]) || isTime(rows[i - 1]) || isTime(rows[i + 1])))
        return Number(said[1]) || null;
    }
  return null;
}

/** The name of a time in front of it, with or without a colon between them. */
const label = (names: string, colon: ':' | ':?') =>
  new RegExp(`(?:${names})(?: suresi| sure| zamani| time)?\\s*${colon}`, 'g');
const PREP = 'hazirlama|hazirlik|hazirlanma|vorbereitung(?:szeit)?|arbeitszeit|prep(?:aration)?|active';
const COOK = 'pisirme|pisme|kochzeit|backzeit|garzeit|koch-?/?backzeit|cook(?:ing)?|bak(?:e|ing)';
/** "Kochen: ca. 25 Minuten"; without the colon these are words of a step. */
const COOKING = 'kochen|backen|garen';
const TOTAL = 'toplam|gesamtzeit|total';
/** "Time: 30 min", but not "Resting time: 2 hours". */
const ONLY_TIME = '(?<![a-z] )(?:time|dauer|sure|(?:fertig|bereit|ready) in)';
/** Beside a "Backzeit" the working time, and alone all of it. */
const WORK = 'zubereitungszeit|zubereitung';

const NAMES_A_TIME = new RegExp(`^(?:${PREP}|${COOK}|${TOTAL}|${WORK})(?:\\b|sure)`);

/** "1 saat 20 dk", "ca. 45 Min.", "1½ hours", "2 Tage" in minutes. */
export function minutesFromWords(text: string): number {
  const t = fold(text).replace(/(\d)\s*m\b/g, '$1 min');
  const days = /(\d+)\s*(?:gun|tage?n?|days?)\b/.exec(t);
  return Number(days?.[1] ?? 0) * 1440 + (minutesIn(t) ?? 0);
}

const AMOUNT_OF_TIME = '(\\d+\\s*(?:saat|std\\.?|dk\\.?|dakika|min\\.?|minuten|minutes))';
const before = (names: string) => new RegExp(`${AMOUNT_OF_TIME}\\s*(?:${names})`, 'g');

/** "Lesedauer: 4 Min.", "5 min read": how long the article takes, not the dish. */
const READING_TIME =
  /(?:lesedauer|lesezeit|read(?:ing)? time|okuma suresi)\s*:?\s*\D{0,8}\d+\s*(?:min[a-z]*|dk|dakika)|\d+[\s-]*min(?:ute)?s? read\b|\d+ (?:dk|dakika)(?:lik)? okuma/g;

/** "90 dk.", "ca. 1 Std. 20 Min.", "1 hour" and nothing else. */
const IS_A_TIME =
  /^(?:(?:ca|etwa|yaklasik|about)\.? ?)?(?:\d+(?:[.,]\d+)?(?: ?[-–] ?\d+)? ?(?:dk|dakika|saat|min[a-z]*|std|stunden?|h|hrs?|hours?)\.?,? ?){1,2}$/;

function readTimes(rows: readonly Row[]): { prepMinutes: number; cookMinutes: number; totalMinutes: number } {
  const isLabel = new RegExp(`^(?:${PREP}|${COOK}|${TOTAL}|${WORK})(?: ?sure| suresi| zamani| ?time| ?zeit)?$`);
  const texts = rows.flatMap((row, i) => {
    if (row.text.length > 160) return [];
    // "HAZIRLANMA SÜRESİ", and "90 dk" in the next line.
    const next = isLabel.test(row.key) ? fold(rows[i + 1]?.text ?? '') : '';
    return [(IS_A_TIME.test(next) ? `${row.key}: ${next}` : fold(row.text)).replace(READING_TIME, ' ')];
  });
  const find = (...patterns: RegExp[]) => {
    for (const pattern of patterns)
      for (const said of texts) {
        for (const match of said.matchAll(pattern)) {
          const minutes = match[1] ? minutesIn(match[1]) : minutesAt(said.slice(match.index + match[0].length));
          if (minutes) return minutes;
        }
      }
    return 0;
  };
  // "Hazırlama: 10 dk Pişirme: 40 dk" with colons, "10 dk hazırlık 40 dk pişirme" without.
  const prep = find(label(PREP, ':'), before('hazirlik|hazirlama|vorbereitung|prep'), label(PREP, ':?'));
  const cook = find(
    label(`${COOK}|${COOKING}`, ':'),
    before('pisirme|pisme|kochen|backen|cook|bake'),
    label(COOK, ':?'),
  );
  const work = find(label(WORK, ':?'));
  // "Zubereitungszeit: 60 Minuten, davon Backzeit: 40" is the exception that says so.
  const beside =
    prep === 0 &&
    work > 0 &&
    cook > 0 &&
    (work < cook || !texts.some((said) => /\b(?:davon|inkl\.?|inklusive)\b/.test(said)));
  return {
    prepMinutes: beside ? work : prep,
    cookMinutes: cook,
    totalMinutes: find(label(TOTAL, ':?'), label(ONLY_TIME, ':?')) || (beside ? 0 : work),
  };
}

// ------------------------------------------------------------------- title --

function metaContent(page: El, name: string): string {
  let content = '';
  walk(page, (el) => {
    if (content) return false;
    if (el.tag === 'meta' && el.raw.includes(name) && (attr(el, 'property') === name || attr(el, 'name') === name))
      content = attr(el, 'content') ?? '';
    return el.tag !== 'body';
  });
  return content.trim();
}

/** The page's own title, without the name of the site. */
export function pageTitle(page: El): string {
  const site = fold(metaContent(page, 'og:site_name'));
  let title = metaContent(page, 'og:title');
  if (!title) {
    walk(page, (el) => {
      if (!title && el.tag === 'title')
        title = textLines(el)
          .map((l) => l.text)
          .join(' ');
      return !title;
    });
  }
  const parts = title.split(/\s+[|–—»·]\s+|\s+-\s+/);
  // A heading on the page that the title starts with is the title without the additions.
  let heading = '';
  walk(page, (el) => {
    if (!heading && /^h[1-3]$/.test(el.tag)) {
      const text = textLines(el)
        .map((l) => l.text)
        .join(' ');
      if (text.length >= 5 && fold(title).startsWith(fold(text))) heading = text;
    }
    return !heading;
  });
  if (heading) return heading;
  while (
    parts.length > 1 &&
    (parts.length > 2 || (site && fold(parts.at(-1)!).includes(site)) || parts.at(-1)!.split(' ').length <= 3)
  )
    parts.pop();
  return parts.join(' - ').trim();
}

/** The nearest heading above the ingredients that names a dish. */
function headingAbove(rows: readonly Row[], index: number): Row | null {
  for (let i = index - 1; i >= Math.max(0, index - 15); i--) {
    const row = rows[i]!;
    if (
      /^(?:yields?|servings?|serves|brew time|(?:prep|cook|total|active)(?:ing|aration)? ?time|portionen|zeit|kac kisilik|sure|glass|difficulty|zorluk)\b/.test(
        row.key,
      )
    )
      continue;
    if (!row.heading || row.key.length < 4 || isIngredientsHeading(row) || END.test(row.key)) continue;
    if (NAMES_A_DISH.test(row.key)) return row;
    // The steps of the dish before: what stands above them is not the name of this one.
    if (isStepsHeading(row)) return null;
    if (row.key.length <= 90 && !row.text.endsWith('?')) return row;
  }
  return null;
}

// ------------------------------------------------------------------ a page --

/**
 * A list written as one paragraph, taken apart: right under a heading, or behind the name of a part ("Şerbeti için: 4
 * bardak şeker, 4 bardak su"). "Zutaten: 2 Eier, …" may also be a summary above the real list, so it counts only with
 * `inline`, for pages that have no other.
 */
function openLists(rows: readonly Row[], inline: boolean): Row[] {
  return rows.flatMap((row, i) => {
    const label = /^([^:.!?]{3,60}?)\s*[:：]\s+(?=\S.{15})/.exec(row.text);
    const name = label && toRow({ ...row, text: `${label[1]}:`, bold: true });
    const named =
      name && ((inline && isIngredientsHeading(name)) || FOR_A_PART.test(name.key) || PART_NAME.test(name.key));
    if (!named && !(rows[i - 1] && isIngredientsHeading(rows[i - 1]!))) return [row];
    const list = (named ? row.text.slice(label![0].length) : row.text)
      .replace(
        /^(?:man nehme|(?:du|ihr|man|wir) (?:brauchst|braucht|brauchen)|you(?:'|’)?(?:ll| will)? need|we need)\s*:?\s+/i,
        '',
      )
      .replace(/[.\s]+$/, '');
    const items = commaItems(list, true) ?? [];
    if (items.length < 3 || items.filter((item) => leadingAmount(fold(item))).length < 2) return [row];
    return [...(named ? [name] : []), ...items.map((text) => toRow({ ...row, text, bold: false }))];
  });
}

/** "İçindekiler" stands over the ingredients on some pages, and over a table of contents on others. */
function withoutContents(rows: readonly Row[]): Row[] {
  const kept: Row[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!/^(?:icindekiler|icerik|inhalt(?:sverzeichnis)?|(?:table of )?contents)$/.test(rows[i]!.key)) {
      kept.push(rows[i]!);
      continue;
    }
    const list = rows[i + 1] ? listOf(rows[i + 1]!.el) : null;
    let end = i + 1;
    while (rows[end] && (isLink(rows[end]!) || (list && ancestors(rows[end]!.el).includes(list)))) end++;
    const contents = rows.slice(i + 1, end);
    if (contents.length === 0 || contents.some((row) => row.amount && hasUnit(row.text) && !isLink(row)))
      kept.push(rows[i]!);
    else i = end - 1;
  }
  return kept;
}

/** "3 / 7" at every picture of a gallery: what comes back with each of them (share, print) is the site's. */
function withoutGallery(rows: readonly Row[]): readonly Row[] {
  const isCounter = (row: Row) => /^\d{1,2}\s*\/\s*\d{1,2}$/.test(row.text);
  const pictures = rows.filter(isCounter).length;
  if (pictures < 3) return rows;
  const first = rows.findIndex(isCounter);
  const seen = new Map<string, number>();
  for (const row of rows.slice(first)) if (row.text.length <= 40) seen.set(row.key, (seen.get(row.key) ?? 0) + 1);
  return rows.filter((row, i) => i < first || (!isCounter(row) && (seen.get(row.key) ?? 0) < pictures - 1));
}

/** "Mangold: Herkunft und Sorten", "Brot richtig einfrieren", "Kekik nedir?": about a food, and no dish. */
const ABOUT_FOOD =
  /einfrier|auftau|haltbar|lager|herkunft|sorten|warenkunde|unterschied|freez|thaw|stor(?:e|age|ing)\b|types of|what is|difference|benefits|sakla|dondur(?!ma)|nedir|faydalar|cesitleri|fark/;

/** "1 lt. süt, salep 4-5 gr, şeker 40 gr, bir çimdik tuz. Salep ve şeker karıştırılır …": the list, and what follows it. */
function listInFront(step: string): [string[], string] {
  for (const m of step.matchAll(/[.;](?:\s+(?=\p{Lu})|$)/gu)) {
    if (m.index > 1000) break;
    const items = commaItems(step.slice(0, m.index), false);
    if (items && items.length >= 3) return [items, step.slice(m.index + m[0].length)];
  }
  return [[], step];
}

/** "Vişne Likörü Nasıl Yapılır?" and the method, with the amounts somewhere in it: better than nothing to start from. */
function methodsOnly(rows: readonly Row[], title: string): PageRecipe[] {
  if (ABOUT_FOOD.test(fold(title))) return [];
  let tries = 0;
  for (const [i, row] of rows.entries()) {
    if (ABOUT_FOOD.test(row.key)) continue;
    const inline =
      row.text.length > 30 &&
      /^(?:zubereitung|yapilisi|hazirlanisi|method|directions?)\b[^.!?]{0,40}:/.test(fold(row.text));
    // On a blog without headings: "Vişne Likörü Nasıl Yapılır?" on a line of its own.
    const isLabel = row.heading || /[?:;]$/.test(row.text);
    if (!inline && !(isStepsHeading(row) && isLabel && !isLink(row))) continue;
    // A page that announces a method so often holds none.
    if (++tries > 20) break;
    const { steps, notes } = readSteps(rows, i);
    if (steps.reduce((sum, step) => sum + commands(step), 0) < 4 || !FOOD_WORD.test(fold(steps.join(' ')))) continue;
    if (inline) steps[0] = steps[0]!.replace(/^[^:]{0,60}:\s*/, '');
    const near = rows.slice(Math.max(0, i - 14), i + 1);
    const [ingredients, rest] = listInFront(steps[0]!);
    const method = [rest, ...steps.slice(1)].filter(Boolean);
    return [
      { title: '', ingredients, groups: [], steps: method, notes, servings: readServings(near), ...readTimes(near) },
    ];
  }
  return [];
}

/** "1 Preheat the oven", "2 Beat the eggs", "3 …": steps whose numbers lack their dot, and no amounts. */
function withDots(rows: readonly Row[]): Row[] {
  const fixed = [...rows];
  const numbers = rows.map((row) => Number(/^(\d{1,2})\s+\p{Lu}/u.exec(row.text)?.[1] ?? 0));
  for (let i = 0; i < rows.length; i++) {
    if (numbers[i] !== 1) continue;
    const steps = [i];
    for (let at = i + 1; at < rows.length && at <= steps.at(-1)! + 3; at++)
      if (numbers[at] === steps.length + 1) steps.push(at);
    const orders = steps.filter((at) => commands(rows[at]!.text.replace(/^\d+\s+/, '')) > 0).length;
    if (steps.length < 2 || orders < 2 || orders * 2 < steps.length) continue;
    for (const at of steps) fixed[at] = toRow({ ...rows[at]!, text: rows[at]!.text.replace(/^(\d+)\s+/, '$1. ') });
    i = steps.at(-1)!;
  }
  return fixed;
}

/** Every recipe the page's text spells out, in page order. */
export function textRecipes(page: El): PageRecipe[] {
  const lines = textLines(page, { skip: isSitePart, joins: isOneIngredient });
  listenFor(lines.map((line) => line.text).join('\n'));
  const plain = withDots(
    withoutContents(
      withoutGallery(
        lines
          .map(amountToFront)
          .map(toRow)
          .filter((row) => row.key !== '' || row.text !== ''),
      ),
    ),
  );
  const title = pageTitle(page);

  const titles = new Map<PageRecipe, Row>();
  const read = (rows: readonly Row[], starts: readonly number[], headed: boolean): PageRecipe[] => {
    const recipes: PageRecipe[] = [];
    let used = 0;
    for (const start of starts) {
      if (start < used) continue;
      const found = readIngredients(rows, headed ? start + 1 : start, headed);
      if (found.ingredients.length < 2 || found.amounts < 1) continue;
      const above = stepsAbove(rows, used, start, found.end);
      const dish = above?.dish ?? headingAbove(rows, start);
      let { steps, notes, end } = above ? { ...above, end: found.end } : readSteps(rows, found.end, dish);
      // "Şerbeti için … Keki için …": the next part follows its own steps under no new heading, or under a part's name.
      for (let part = 0; part < 4 && steps.length > 0; part++) {
        const next = rows[end];
        if (!next) break;
        const named = isIngredientsHeading(next) && PART_OF_INGREDIENTS.test(next.key);
        // Under a heading of its own it is another dish, not another part.
        const another = rows
          .slice(Math.max(found.end, end - 3), end + 1)
          .some((row) => row.heading && !row.amount && !namesAPart(row));
        if (!named && (another || !isNextPart(rows, end))) break;
        const more = readIngredients(rows, named || !next.amount ? end + 1 : end, false);
        if (more.ingredients.length < 2) break;
        const rest = readSteps(rows, more.end);
        if (named || !next.amount)
          found.groups.push({ at: found.ingredients.length, name: next.text.replace(/\s*:\s*$/, '') });
        found.ingredients.push(...more.ingredients);
        steps.push(...rest.steps);
        notes.push(...rest.notes);
        end = Math.max(rest.end, more.end);
      }
      const before = recipes.at(-1);
      const belongs =
        before &&
        dish &&
        (namesAPart(dish) ||
          isNamedIn(dish.key, before.title || title) ||
          isOneMeal(dish.key, keyOf(before.title), title));
      if (belongs && start - used < 8) {
        // "FILLING:" with ingredients and steps of its own belongs to the dish above it.
        before.groups.push({ at: before.ingredients.length, name: dish.text.replace(/\s*:\s*$/, '') });
        before.ingredients.push(...found.ingredients);
        before.steps.push(...steps);
        before.notes.push(...notes);
        used = Math.max(end, found.end);
        continue;
      }
      const near = rows.slice(Math.max(0, start - 14), Math.max(end, found.end));
      const ahead = rows.slice(Math.max(0, start - 14), start);
      recipes.push({
        title: dish?.text.replace(/^\d{1,2}\s*[.)]\s+/, '').replace(/\s*:\s*$/, '') ?? '',
        ingredients: found.ingredients,
        groups: found.groups,
        steps,
        notes,
        // Tables of nutrients and buttons can push "Serves: 3" far away from the list.
        servings:
          readServings(near) ??
          pieces(ahead, near) ??
          readServings(rows.slice(Math.max(0, start - 60), start), [SERVINGS_LABEL]),
        ...readTimes(near),
      });
      if (dish) titles.set(recipes.at(-1)!, dish);
      used = Math.max(end, found.end);
    }
    return recipes;
  };

  const underHeadings = (rows: readonly Row[]) => {
    const headings = rows.flatMap((row, i) => (isIngredientsHeading(row) ? [i] : []));
    return read(rows, headings, true).filter((r) => r.steps.length > 0 || r.ingredients.length >= 3);
  };
  const hasSteps = (r: PageRecipe) => r.steps.length > 0;
  const rows = openLists(plain, false);
  let recipes = underHeadings(rows);
  for (const other of [() => underHeadings(openLists(plain, true)), () => read(rows, denseRuns(rows), false)]) {
    if (recipes.some(hasSteps)) break;
    const found = other().filter(hasSteps);
    if (found.length > 0) recipes = found;
  }
  if (recipes.length === 0) recipes = methodsOnly(rows, title);
  if (recipes.some(hasSteps)) recipes = recipes.filter(hasSteps);
  // One recipe: the page's title names it. Several: each has a heading of its own, usually with the same tag.
  const names = (text: string) => /\b(?:recipe|rezept|tarifi?)\b/.test(fold(text));
  const [first, second] = recipes;
  if (first) {
    const [mine, next] = [titles.get(first), second && titles.get(second)];
    // "Why my grandmother never bought dessert", and further down "Vanilla custard" over the ingredients.
    const isStory =
      mine &&
      /^h[1-4]$/.test(mine.tag) &&
      !DISH.test(fold(title)) &&
      DISH.test(mine.key) &&
      mine.key.split(' ').length <= 6 &&
      !isForAPart(mine.key) &&
      !namesAPart(mine);
    const own = second
      ? mine && (names(first.title) || (HEADING_TAG.test(mine.tag) && mine.tag === next?.tag))
      : mine && !isStepsHeading(mine) && ((names(first.title) && !names(title)) || isStory);
    if (!own) first.title = title || first.title;
  }
  for (const r of recipes) r.title ||= title;
  return recipes;
}

/** Navigation, footers, and what readers write below. */
const COMMENTS =
  /^(?:comments?|comments?-(?:list|area|section)|commentlist|comment-respond|respond|disqus_thread|kommentare?|yorumlar)$/;
function isSitePart(el: El): boolean {
  if (el.tag === 'nav' || el.tag === 'footer') return true;
  return (
    /comment|respond|disqus|kommentar|yorumlar/.test(el.raw) &&
    `${attr(el, 'id') ?? ''} ${attr(el, 'class') ?? ''}`.split(/\s+/).some((name) => COMMENTS.test(name))
  );
}
