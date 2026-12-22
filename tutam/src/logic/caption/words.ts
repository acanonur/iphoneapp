/**
 * The words a recipe caption is made of, in English, Turkish and German:
 * amounts and units, verbs that tell the cook to do something, headings,
 * advertising. Everything is compared in small ASCII letters (see `fold`), so
 * each word stands here once, without its accents.
 */

export type Lang = 'en' | 'tr' | 'de';

// ---------------------------------------------------------------- characters

const ASCII: Readonly<Record<string, string>> = {
  ı: 'i',
  ş: 's',
  ğ: 'g',
  ç: 'c',
  ö: 'o',
  ü: 'u',
  ä: 'a',
  ß: 's',
  â: 'a',
  î: 'i',
  û: 'u',
  é: 'e',
  è: 'e',
  ê: 'e',
  á: 'a',
  à: 'a',
  í: 'i',
  ó: 'o',
  ô: 'o',
  ú: 'u',
  ñ: 'n',
  ù: 'u',
  ì: 'i',
  ò: 'o',
  '’': "'",
  '‘': "'",
  '´': "'",
  '`': "'",
  '–': '-',
  '—': '-',
  '‐': '-',
  '‑': '-',
  '−': '-',
};
/** Lower-case and without accents, one character for one character: "Çay Kaşığı" -> "cay kasigi". */
export const fold = (s: string) =>
  s
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/[^\x00-\x7f]/g, (c) => ASCII[c] ?? c);

/** Pictures, arrows, dingbats and what joins them. Digits, # and * are Emoji too, but not here. */
export const PICTURE =
  '[\\u{1F000}-\\u{1FAFF}\\u{2190}-\\u{21FF}\\u{2300}-\\u{23FF}\\u{2460}-\\u{27BF}\\u{2900}-\\u{297F}\\u{2B00}-\\u{2BFF}\\u{3030}\\u{303D}\\u{E0020}-\\u{E007F}\\u{FE0E}\\u{FE0F}\\u{200D}\\u{20E3}]';
export const PICTURES = new RegExp(PICTURE, 'gu');
export const LEADING_MARK = new RegExp(
  `^(?:${PICTURE}|[\\s•·∙●○◦‣⁃▪▫■□►▸*~>|=_"“”„«»]|[-–—]+(?=\\s|\\D|\\d+\\s*[-–]\\s*\\d))+`,
  'u',
);

/** "çırpıyoruz.tavamızı yağlıyoruz.ve ...": no space behind the full stop. Once it may be an address, twice it is a habit. */
const GLUED_SENTENCES =
  /(?<![\p{L}\d/@.:-])(\p{Ll}{4,}[.!])(?=(?!(?:com|net|org|info|tv|de|at|ch|eu|io|co|me|ly|tr)(?!\p{L}))\p{Ll}{2,}(?![\p{L}/@.]))/gu;

export function clean(raw: string): string {
  const text = raw
    .normalize('NFC') // some captions spell "ş" as "s" + a separate cedilla
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000\t]/g, ' ')
    .replace(/[\u200b\u200c\u200e\u200f\u2060-\u2064\ufeff\u00ad\u2800\u3164]/g, '')
    .replace(/[\u{1D400}-\u{1D7FF}\uFF01-\uFF5E]+/gu, (s) => s.normalize('NFKC')) // "𝗭𝘂𝘁𝗮𝘁𝗲𝗻" -> "Zutaten"
    .replace(/\u2044/g, '/')
    .replace(/ {2,}/g, ' ')
    .replace(/^@.{1,40}? adlı kullanıcıya yanıt veriliyor\s*|^(?:Replying to|Antwort auf) @\S+\s*/gm, '') // TikTok
    .replace(/(\p{Ll}{2}[).]?[.!])(?=\p{Lu}\p{Ll}+\s)/gu, '$1 ') // "sugar.Shake well"
    .replace(/(\b(?:recipe|rezept|tarifi?)\s*:)\s*(?=[\d½¼¾⅓⅔⅛])/gi, '$1\n')
    .replace(/(\d\s?)(kg|g|ml|cl|EL|TL)(?=[A-ZÄÖÜ][a-zäöü])/g, '$1$2 ') // "250 gMehl"
    .replace(/\s*(?:https?:\/\/)?(?:pic\.twitter\.com|t\.co)\/\S+/g, '');
  return (text.match(GLUED_SENTENCES)?.length ?? 0) >= 2 ? text.replace(GLUED_SENTENCES, '$1 ') : text;
}

// ---------------------------------------------------------------- amounts

const FRACTION = '[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]';
const ONE = `(?:\\d+\\s*(?:and\\s|und\\s|-|\\s)\\s*\\d+\\s?/\\s?\\d+|\\d+\\s?${FRACTION}|\\d+\\s?/\\s?\\d+|\\d+(?:[.,]\\d+)?|[.,]\\d+|${FRACTION})`;
export const NUMBER = `${ONE}(?:\\s*(?:-|to|bis|ila|or|oder|veya|ya ?da|/)\\s*${ONE}|\\s${ONE}(?=\\s(?:su|cay|yemek|tatli|bardak|adet|kasik)))?(?:\\s?bucuk)?(?:'?(?:er|ar|ser|sar)(?![a-z]))?`;
const WORD_NUMBER: Readonly<Record<Lang, string>> = {
  en: '(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|half(?: an?)?|quarter|a quarter|a half|some|few|a few|several|a couple(?: of)?|a little|a bit of)',
  tr: '(?:bir(?:er| ?kac| bucuk| miktar)?|iki(?:ser)?|uc(?:er)?|dort|bes|alti|yedi|sekiz|dokuz|on(?! top)|yarim(?:sar)?|ceyrek|biraz|az|cok az(?: miktarda)?)',
  de: '(?:ein(?:e|en|er)?(?: halbe[rsn]?| viertel| paar| bisschen| wenig)?|zwei|drei|vier|funf|sechs|sieben|acht|neun|zehn|zwolf|halbe[rs]?|etwas|einige)',
};
const APPROX =
  '(?:(?:ca\\.?|circa|etwa|ungefahr|about|approx\\.?|approximately|around|yaklasik|je|jeweils|evtl\\.?|eventuell|optional:?|gut|knapp|toplam)\\s+|ca\\.|~\\s?|\\+\\s?/?\\s?-\\s?|±\\s?)';
const SIZE =
  '(?:gehaufte[rnsm]?|gestrichene[rnsm]?|geh\\.|gestr\\.|heaping|heaped|level|rounded|scant|generous|large|small|medium|big|kleine[rnsm]?|grose[rnsm]?|mittlere[rnsm]?|dolu(?: dolu)?|silme|tepeleme|buyuk(?: boy)?|kucuk(?: boy)?|orta(?: boy)?|full|x|gute[rnsm]?|volle[rnsm]?)';

const UNITS: Readonly<Record<Lang, string>> = {
  en: 'g|gr|grams?|kg|kilos?|kilograms?|oz\\.?|ounces?|lbs?\\.?|pounds?|ml|milliliters?|millilitres?|cl|dl|l|liters?|litres?|tsps?\\.?|tspn|tea ?spoons?(?:ful)?|coffee spoons?|tbsps?\\.?|tbs\\.?|tbspn|tblsp|table ?spoons?(?:ful)?|cups?|glass(?:es)?|teacups?|pints?|quarts?|gallons?|fl\\.? ?oz\\.?|cloves?|slices?|bunch(?:es)?|sprigs?|stalks?|stems?|heads?|leaf|leaves|pinch(?:es)?|dash(?:es)?|drops?|handfuls?|cans?|tins?|jars?|packs?|packets?|packages?|pkgs?\\.?|bags?|box(?:es)?|bottles?|sticks?|sheets?|pieces?|pcs?\\.?|knobs?|splash(?:es)?|scoops?|shots?|parts?|inch piece|cda|cdta',
  tr: 'g|gr\\.?|gram|kg|kilo|ml|mililitre|cl|lt|l|litre|su bardag[a-z]*|cay bardag[a-z]*|kahve fincan[a-z]*|turk kahvesi fincan[a-z]*|bardak|bardag[a-z]*|fincan|yemek kasi[gk][a-z]*|corba kasi[gk][a-z]*|tatli kasi[gk][a-z]*|cay kasi[gk][a-z]*|kahve kasi[gk][a-z]*|kasik|yk|tk|ck|sb|cb|adet|tane|dis|demet|bas|dal|sap|tutam|cimdik|avuc|paket|pkt?\\.?|poset|kutu|kase|kavanoz|sise|dilim|yaprak|baglam|cubuk|olcek|olcu|kepce|parca|damla|parmak|rulo|top|bardaktan|litrelik',
  de: 'g|gr\\.?|gramm|kg|kilo|pfund|ml|cl|dl|l|liter|tl|teeloffel|teel\\.?|el|essloffel|esloffel|ess?l\\.?|tassen?|becher|glas|glaser|stk?\\.?|stuck(?:e)?|zehen?|knollen?|scheiben?|bund|zweige?|blatt|blatter|stangen?|prisen?|msp\\.?|messerspitzen?|spritzer|schuss|schus|tropfen|dosen?|pck\\.?|pkg\\.?|packchen|packung(?:en)?|pack|p\\.|tuten?|beutel|flaschen?|wurfel|rollen?|kopf|kopfe|hand ?voll|hande voll|loffel|kugeln?|glaschen|streifen',
};
export const UNIT = `(?:${[UNITS.en, UNITS.tr, UNITS.de]
  .join('|')
  .split('|')
  .filter((u, i, all) => all.indexOf(u) === i)
  .sort((a, b) => b.length - a.length)
  .join('|')})`;
/** What a number can count that is not an ingredient: time, heat, people, price, size. */
const NOT_FOOD =
  '(?:\\s*[-–]?\\s*(?:°|º|%|€|\\$|£|₺|:\\d)|\\s*[-–]?\\s*(?:grad|derece|degrees?|celsius|fahrenheit|f|min|mins|minutes?|minuten?|dk|dakika(?:da|lik)?|sn|saniye|sec|seconds?|sek|sekunden?|saat(?:te|lik)?|sa|hours?|hrs?|h|std|stunden?|days?|tagen?|tage|gun|gunluk|weeks?|wochen?|months?|monate|years?|jahren?|yil|yillik|kisi|kisilik|porsiyon(?:luk)?|portionen|portion|personen|people|persons|servings?|kcal|kalori|calories?|cal|kj|cm|mm|inch(?:es)?|euro|eur|lira|zutaten|ingredients|recipes?|rezepte?|tarif|times?|mal|kez|defa|likes?|followers?|follower|views|watt)(?![a-z]))';

const LEAD_NUMBER = new RegExp(`^(?:${APPROX}){0,2}${NUMBER}(?:\\s*${SIZE}(?![a-z])){0,2}(?:\\s*(${UNIT})(?![a-z]))?`);
const LEAD_NOT_FOOD = new RegExp(`^(?:${APPROX}){0,2}${NUMBER}${NOT_FOOD}`);
const LEAD_WORD = new RegExp(
  `^(?:${APPROX}){0,2}(?:${WORD_NUMBER.tr}|${WORD_NUMBER.de}|${WORD_NUMBER.en})(?:\\s+${SIZE}(?![a-z])){0,2}\\s+(${UNIT})(?![a-z])`,
);
export const LEAD_UNIT =
  /^(?:prise|handvoll|pinch|dash|handful|splash|drizzle|zest|juice|saft|abrieb|schuss|schus|etwas|a |some )(?![a-z])/;
/** "Mehl 400g", "Zucker: 20 g", "Apples – 8 oz (225 g)": the name first. */
export const TAIL_AMOUNT = new RegExp(
  `^([a-z][^\\d(]{1,40}?(?:\\([^)]*\\))?[^\\d(]{0,20}?)\\s*[:=-]?\\s*((?:${APPROX}){0,2}${NUMBER}\\s*(?:${SIZE}\\s+)?(?:${UNIT})(?![a-z])(?:\\s*\\([^)]*\\))?(?:\\s*[-,+].*)?)$`,
);

interface Amount {
  unit: boolean;
  end: number;
}
/** The amount a line starts with. */
export function leadingAmount(f: string): Amount | null {
  if (LEAD_NOT_FOOD.test(f)) return null;
  const n = LEAD_NUMBER.exec(f);
  if (n) return { unit: !!n[1], end: n[0].length };
  const w = LEAD_WORD.exec(f);
  return w ? { unit: true, end: w[0].length } : null;
}

// ---------------------------------------------------------------- verbs: does a line tell the cook to do something?

// Turkish puts the verb last and marks it with an ending. The endings that no food noun has are enough
// by themselves ("ekleyelim", "karıştırıyoruz", "pişirip"); "-in" and the bare stem need a known verb.
const TR_ENDING =
  /(?:^|[^a-z])(?!yorum|yardim|surup|(?:syr|ketch|cats|turn|parsn|str|equ|goss|pick|make)[iu]p(?![a-z])|[a-z]*[ae]bilir(?![a-z])|sahip|kulup|youtube|gerek|sadece|bugun)(?:[a-z]{2,}(?:alim|elim|[aeiu]yoruz|[aeiu]yorum|dikten|diktan|duktan|tikten|tiktan|tuktan|dugunda|diginde|arak|erek|yinca|yince|yunca|dirin|dirip|durup)|[a-z]{3,}(?:ip|up|dim|dum|tim|tum|ilir|ulur|enir|anir|unur|inir))(?![a-z])/g;
/** "ekleyip", "karıştırarak": these link to the real verb. */
export const TR_LINKING =
  /(?:^|[^a-z])[a-z]{3,}(?:ip|up|arak|erek|dikten|diktan|duktan|tikten|tiktan|tuktan|yinca|yince|yunca)(?![a-z])/g;
const TR_COMMAND =
  /(?:^|[^a-z])(?:(?:karistir|ekle|pisir|dogra|cirp|yogur|dok|hasla|kavur|serp(?:istir)?|yerlestir|isit|dinlendir|suz|rendele|kaynat|sogut|hazirla|birak|dilimle|erit|yika|susle|beklet|mayalandir|kapat|kapla|cevir|batir|kizart|sotele|ayir|yuvarla|katla|firinla|paylastir|islat|doldur|uygula|gezdir|yagla|karamelize et|marine et|ilave et|servis et|sur|koy|kes|al|sar|ac|bol|diz|ser|ez|sik|gecir|cikar|indir|bula|ele|demle|sirala|bastir|(?:servis|sekil|firina|karisim|hamur|top) (?:yap|ver)|(?:altini|atesi|ocagi) kis)(?:y?[iu]n(?:[iu]z)?)?|(?:servis|ilave|marine|ikram|elde) ed[ei]\w*)(?=\s*(?:[.,;!)]|ve(?![a-z])|$))/g;
const TR_POLITE =
  /(?:^|[^a-z])(?:karistir|ekley|pisir|dogray|cirp|yogur|dok|haslay|kavur|serp|yerlestir|isit|dinlendir|suz|rendeley|kaynat|sogut|hazirlay|birak|dilimley|erit|yikay|susley|beklet|mayalandir|kapat|cevir|batir|kizart|soteley|ayir|yuvarlay|katlay|firinlay|paylastir|doldur|diz|koy|kes|al|ed)[iu]n(?:[iu]z)?(?![a-z])/g;
// German: an infinitive at the end of a clause ("Zwiebel schälen und würfeln"), or a command at its start.
const DE_INFINITIVE =
  /(?:^|\s)(?!ge(?!ben|niesen|lieren|hen)|(?:den|einen|keinen|meinen|deinen|ihren|seinen|zusammen|oben|unten|wegen|neben|eben|sieben|zehn|kleinen|grosen|grobe[rn]?|feinen|frischen|warmen|kalten|heisen|beiden|vielen|allen|jeden|diesen|etwas|morgen|abends)(?![a-z]))([a-z]{2,}(?:en|ern|eln))(?=\s*(?:[.,;!)/…]|- |und(?![a-z])|oder(?![a-z])|$))/g;
const DE_COMMAND =
  /(?:^|[.!?;:,]\s*|(?:und|dann|danach|anschliesend|zuerst|nun|jetzt)\s+)(?:gib|gebt|geben sie|ruhre?|ruhrt|mische?|mischt|vermenge|vermische|verruhre|verknete|backe?|backt|koche?|kocht|brate|bratet|schneide?|schneidet|schale|schalt|wurfle|hacke|hackt|knete|knetet|rolle|rollt|lege|legt|streiche|streicht|bestreiche|streue|streut|bestreue|giese|giest|erhitze|erhitzt|heize|heizt|puriere|puriert|wurze|wurzt|serviere|serviert|lasse?|lasst|stelle|stellt|verteile|verteilt|forme|formt|fulle|fullt|hebe|hebt|schlage|schlagt|halbiere|halbiert|viertele|reibe|reibt|nimm|nehmt|garniere|garniert|belege|belegt|schmecke|schmeckt|schmelze|roste|rostet|dunste|koechle|kochle|wasche|wascht|presse|trenne|decke|bedecke|taste|mixe|mixt|zerkleinere|zerdrucke)(?![a-z])/g;
const EN_COMMAND =
  /(?:^|[.!?;:)]\s+|,? (?:and|then|&) |(?:^|[.!?] )(?:then|next|now|finally|first|gently|carefully|slowly|lightly|meanwhile,?|immediately|quickly|just|to serve,?|once [^,]{3,40},)\s+)(?:add|mix|stir|combine|heat|preheat|bake|cook|boil|simmer|fry|whisk|pour|place|put|cut|chop|slice|dice|mince|blend|season|serve|let|remove|drain|bring|melt|knead|roll|spread|sprinkle|top|garnish|cover|transfer|set|refrigerate|chill|freeze|beat|fold|toss|rinse|wash|peel|grate|spoon|brush|turn|reduce|return|take|make|use|start|begin|roast|grill|shake|strain|marinate|rest|allow|repeat|saute|microwave|sift|warm|crack|break|squeeze|press|shape|form|line|grease|dust|arrange|layer|assemble|soak|lay|dip|coat|flip|stuff|fill|wrap|steam|toast|chuck|pop|brown|deglaze|throw|tip|leave|keep|scoop|drizzle|store|prepare|increase|lower|stand|pat|massage|insert|process|dissolve|activate|muddle|stretch|divide|separate|scatter|finish|wait|decorate|sear|halve|trim|whip|shred|swirl|scrape|skim(?! milk)|mash(?= (?:the|them|it|until|with|up|well|in|everything))|stick (?:it|them|the|in|everything))(?![a-z:])/g;
export const ENGLISH_ORDER =
  /^(?:add|mix|stir|combine|heat|preheat|bake|cook|boil|simmer|fry|whisk|pour|place|put|cut|chop|slice|blend|season|let|drain|bring|melt|knead|roll|spread|sprinkle|cover|set|chill|freeze|beat|fold|toss|roast|grill|shake|strain|marinate|stick|chuck|pop|throw|decorate|sear|halve|trim|whip|shred|swirl|scrape|skim(?! milk)|mash(?! ?(?:potato|and)))(?![a-z])/;
/** "Roast chicken", "Cut green beans", "Toast": in a list, the name of something that begins like an order. */
export function namedLikeOrder(f: string): boolean {
  EN_COMMAND.lastIndex = 0;
  const isFirst = EN_COMMAND.exec(f)?.index === 0;
  EN_COMMAND.lastIndex = 0;
  if (!isFirst || wordCount(f) > 5) return false;
  return f.includes(' ')
    ? !/ (?:well|together|until|in|into|it|them|all|everything|for|with|aside|again|over|up|on|off|out|gently|slowly|the)(?![a-z])/.test(
        f,
      )
    : /^(?:toast|garnish|roast|dip)$/.test(f);
}
const EN_SETTING =
  /(?:^|[.!?] )(?:in|to|into|on|over|using) (?:an? |the )?(?:\S+ ){0,3}(?:bowl|pan|pot|skillet|blender|jar|saucepan|processor|mixer|shaker|glass|dish|heat|pasta|mixture)(?![a-z])/g;
export const OVEN =
  /(?:\d\s*(?:°|º|grad|derece|degrees?)|(?:bake|backen|ofen|oven|firin|airfryer|umluft|heisluft|unterhitze|oberhitze)(?![a-z]).*\d)/;
export const DURATION = /\d\s*(?:min|dk|dakika|°|º|grad|derece|std|stund|saat|hours?|hrs?)(?![a-z]*hazir)/;

const MARKERS: Readonly<Record<Lang, RegExp>> = {
  tr: /(?:^|[^a-z])(?:ve|icin|bir|ile|bu|cok|bardagi|kasigi|adet|yemek|tarif|tarifi|malzemeler|sonra|kadar|olsun|su|tuz|un|yag|yagi)(?![a-z])/g,
  de: /(?:^|[^a-z])(?:und|der|die|das|den|dem|mit|fur|ein|eine|zum|ist|nicht|auf|im|el|tl|zutaten|oder|dann|bei|rezept|mehl|zucker)(?![a-z])/g,
  en: /(?:^|[^a-z])(?:the|and|of|with|for|to|in|is|you|this|cups?|tbsp|tsp|recipe|until|or|then|salt|sugar|minutes|ingredients)(?![a-z])/g,
};
/** The languages a text is written in, for the verbs to look for. All three when it does not say. */
function languages(text: string): Set<Lang> {
  const f = fold(text),
    all = ['tr', 'de', 'en'] as const;
  const n = all.map((l) => f.match(MARKERS[l])?.length ?? 0),
    most = Math.max(...n);
  return new Set(all.filter((_, i) => most < 3 || n[i]! >= most * 0.3));
}
/** Set for the text being read: an English "-en" word is not a German infinitive. */
let spoken: ReadonlySet<Lang> = new Set<Lang>(['tr', 'de', 'en']);

/** Tells `commands` which languages to expect. Call it before reading a text. */
export function listenFor(text: string): void {
  spoken = languages(text);
}

/** How many things a line tells the cook to do. */
export function commands(text: string): number {
  // "(chopped)" and "zum Bestreichen" describe; they do not tell. "Schale einer Zitrone" is the peel, and "schäle" the order.
  const f = fold(text.replace(/(?<!\p{L})schalen?(?!\p{L})/giu, ' '))
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(?:^|[^a-z])(?:zum|beim|zur) [a-z]+/g, ' ')
    // "Squeeze of lime" is an amount, "squeeze the lime" an order.
    .replace(/^(?:squeeze|drizzle|sprinkle|slice|scoop|dusting|splash|dash)s? of (?!the )/, 'some ');
  let n = 0;
  for (const p of [
    ...(spoken.has('tr') ? [TR_ENDING, TR_COMMAND, TR_POLITE] : []),
    ...(spoken.has('de') ? [DE_COMMAND] : []),
    ...(spoken.has('en') ? [EN_COMMAND, EN_SETTING] : []),
  ])
    n += f.match(p)?.length ?? 0;
  if (!spoken.has('de')) return n;
  // Only words written in small letters can be German verbs: "Kuchen" is not one, "backen" is.
  n +=
    fold(
      text
        .replace(/\([^)]*\)/g, ' ')
        .replace(/(?:^|\s)(?:zum|beim|zur)\s+\S+/gi, ' ')
        .replace(/\p{Lu}[\p{L}-]*/gu, 'X'),
    ).match(DE_INFINITIVE)?.length ?? 0;
  return n;
}
export const tellsToDo = (text: string) => commands(text) > 0;

// ---------------------------------------------------------------- headings and noise

export const H_INGREDIENTS =
  /^(?:(?:the|die|all(?:e)?|gerekli|gereken|main|benotigte|unsere|meine|tum) )?(?:ingredients?(?: list)?|ingredienti|zutaten(?:liste)?|malzeme(?:ler|leri|si|lerimiz|listesi)?|icindekiler|gerekenler|what you(?:'ll| will)? need|you(?:'ll| will)? ?need|what we need|we need|(?:das |was )?(?:du|ihr|man) (?:brauchst|braucht)|(?:das |was )?brauchst du|(?:das |was )?braucht ihr|einkaufsliste|shopping list)(?![a-z])|(?:malzemeler|malzemeleri|zutaten|ingredients)$/;
export const H_STEPS =
  /^(?:(?:the|die|und|recipe|cooking) )?(?:zubereitung(?:sschritte)?|anleitung(?:en)?|so geht'?s|so gehts|so wird'?s(?: gemacht)?|so (?:machst|macht) (?:du|ihr|man)|vorgehen(?:sweise)?|schritte?(?: fur schritt(?: anleitung)?)?|arbeitsschritte|instructions?|directions?|method|steps?|preparation|procedure|how to make(?: it)?|how to|how it'?s made|here'?s how(?: to make it)?|what to do|to make(?: it)?|yapilis[i]?|yapilisi|hazirlanis[i]?|hazirlik|hazirlama(?:si)?|yapimi|yapim asamalari|nasil yapilir|pisirilisi)(?![a-z])/;
export const H_RECIPE = /^(?:(?:the|full|das|hier das) )?(?:recipes?|rezepte?|tarif|tarifi|tarifler)$/;
/** A line that is nothing but the name of a part of the dish. */
export const PART =
  /^(?:der |die |das |the |fur den |fur die )?(?:teig|muerbeteig|murbeteig|boden|fullung|belag|topping|toppings|streusel|glasur|guss|gus|marinade|dressing|dough|batter|filling|frosting|icing|crust|glaze|hamur|hamuru|ic harci|harci|sosu|serbeti|kremasi|ganaj|susleme|deko|dekoration|spices|gewurze|baharatlar|optional(?: (?:add ons?|extras?|toppings?|zutaten))?|add ons?|extras)$/;
export const H_OTHER =
  /^(?:(?:chef'?s|pro|my|mein|kleiner|extra|quick|serving) )?(?:notes?|notlar?|not|tips?|tipps?|ipucu|ipuclari|puf nokta(?:si|lari)?|hinweise?|notiz(?:en)?|nutrition(?:al)?(?: facts| info)?|macros?|calories|nahrwerte|kalorien|besin degerleri|kalori|equipment|tools|utensils|utensilien|kuchenhelfer|kitchen tools|storage|aufbewahrung|music|musik|muzik|timestamps?|chapters|kapitel|links?|products used|produkte|shop(?:ping)?|faq|about|follow|contact|sponsor|werbung|anzeige|disclaimer|english(?: below| version)?|deutsch|turkce|see also|related|more recipes|weitere rezepte|diger tarifler|serving suggestions?|more|diger videolar\w*|weitere videos|more videos|props|links to)(?![a-z])/;
export const COMPONENT_WORD =
  /(?:^|[^a-z])(?:teig|boden|fullung|creme|belag|topping|streusel|glasur|guss|gus|sose|sauce|marinade|dressing|dough|batter|filling|frosting|icing|crust|glaze|garnish|dip|base|spices|seasoning|gewurze|deko|dekoration|dekor|salat|salad|syrup|sirup|hamur|hamuru|harci|harc|kremasi|krema|sos|sosu|serbeti|serbet|ganaj|baharatlar|susleme|keki|kek|uzeri|uzerine|ici|ic harci|fruit|whipped cream|meat|vegetables|gemuse)(?![a-z])/;
/** The form it is baked in, not something to do. */
export const PAN =
  /^(?:\S+ )?(?:form|springform|backform|kastenform|blech|tin|pan|tepsi|kalip|borcam|auflaufform)(?![a-z]).{0,12}\d/;
export const TR_FOR = /(?:^|\s)(?:icin|ici)$/;
export const EN_DE_FOR = /^(?:for|fur|furs|zum|zur|to serve|top with)(?: |$)/;
/** "Zum Bestreuen Sesam", "Für die Form Butter", "For garnish parsley": what it is for, and behind it something to buy. */
export const USE_AND_FOOD =
  /^(?:zu[mr] (?!teig|boden)[a-z]+|(?:fur|for) (?:(?:die|den|das|the) )?(?:form|blech|arbeitsflache|pfanne|garnitur|deko|dekoration|garnish(?:ing)?|serving|frying|dusting|greasing|decorating|decoration|pan|tin)) (?!(?:and|und|or|oder|mit|with|the|die|den|das|der|ein|eine|a|an|in|im|auf|on)(?: |$))[a-z]/;
/** "Ceviz içi", "Fındık içi", "Ekmek içi": kernels and crumbs, and no filling. */
export const KERNEL =
  /(?:^|\s)(?:ceviz|findik|badem|fistik|fistigi|cekirdek|cekirdegi|kestane|ekmek|bakla|bezelye|borulce) ici$/;

/** What an ingredient can be for: "un tezgah için", "yağ kızartmak için". */
const USE = /^(?:\S+m[ae]k?|servis|sunum|garnitur|tezgah\S*|kali[bp]\S*|tepsi\S*|uzer\S*|ust\S*)$/;
/** "kekin üzeri", "hamuru açmak", "köfteleri kızartmak": the word in front belongs to it. "Tarçın" is no genitive. */
const BELONGS =
  /^(?:uzer|ust|ic|ara|hamur|kali[bp]|tepsi)|^(?!(?:tarcin|zeytin|margarin|vanilin|jelatin|protein)$)\S{2,}[iu]n$|l[ae]ri$|^(?!suyu$)\S{2,}y[iu]$|^ve$/;
/** The words in front of "için", folded: do they end in something to buy and what it is for? */
export const isThingForUse = (words: readonly string[]): boolean =>
  words.length > 1 && USE.test(words.at(-1)!) && !BELONGS.test(words.at(-2)!);

export const PROMO = new RegExp(
  [
    // English
    'subscri',
    'follow (?:me|us|for|my|along|@)',
    'link in',
    'in (?:my )?bio',
    'comment (?:below|recipe|")',
    'let me know',
    '(?:post|share|send)(?: us| me)? your',
    // "Save it for the sauce" is about the water of the pasta.
    'save (?:this|it(?! for the)|for later(?=[^a-z]*$))',
    'share (?:this|it|with)',
    'tag (?:a|someone|me|your)',
    'like (?:and|&|if|this(?:\\?| (?:recipe|video|post|reel|one)))',
    'hit the',
    'check out',
    'full recipe',
    'recipe (?:is )?(?:on|in|at|link)',
    'newsletter',
    'cookbook',
    'discount',
    'affiliate',
    'sponsor',
    'giveaway',
    'amazon',
    'patreon',
    'thanks? (?:you )?for watching',
    'my (?:website|blog|channel)',
    'use code',
    'click',
    'watch (?:my|this|the (?:full |whole |entire )?(?:video|reel|clip|tutorial|story))',
    'turn on (?:the |your |my |post |all )*(?:notif|bell|alert|sound|caption|subtitle)',
    'dm me',
    // "Cover with a cloth (see below)" is a step.
    '(?:recipe|see) below(?!\\))',
    'rezept unten',
    'tarif(?:i|in tamami)? asagida',
    "(?:do not|don't) miss",
    'like button',
    'more recipes',
    'my recipes',
    'tried (?:this|it)',
    // Turkish
    'abone',
    'kayde[td](?:me|in|i|$)',
    'begen(?:i(?![a-z])|ilen|me|ip)',
    'yorum',
    // Not "paylaştırın": that shares the dough out.
    'paylas(?!t[iu]r)',
    'profil(?:im|de|e)',
    'kanal(?:im|a|i)',
    'etiketle',
    'isbirligi',
    'reklam',
    'videolu',
    'detayli tarif',
    // Into the oven, and an eye on it.
    '(?<!(?:firin|ocag|dolab|buzlug|dondurucu|izgara|mikrodalga|tava|tencere|sicag)[a-z]* )gonder',
    // "Pişmesini takip edin" is a step, "beni takip edin" an advertisement.
    '(?:beni|bizi|sayfa[a-z]*|hesa[pb][a-z]*|medya[a-z]*|kanal[a-z]*|blog[a-z]*|instagram[a-z]*|youtube[a-z]*|lutfen) (?:[a-z]+ )?takip',
    'takip(?:te kal| icin| etmeyi| etmek| edersen|ci|lesel|le| ?[+&@]|(?=[^a-z]*$))',
    'tikla',
    'afiyet (?:olsun|sifa|seker)(?=[^a-z]*$)',
    'tarifler icin',
    'bildirim',
    'diger video',
    'videoyu',
    'arkadas(?:lar)?i',
    // German
    'abonnier',
    'folg(?:t|e) (?:mir|uns|mein|unser|gern|doch|fur|und|@)',
    'im profil',
    'speicher(?:n|e|t)',
    'kommentier',
    'kommentar',
    'markier[a-z]* (?:eine?[rn]? |deine?[rn]? |eure?n? |uns|mich|jemand|@)',
    'auf meinem blog',
    'auf dem blog',
    'dieses? video',
    'sozialen (?:medien|netzwerken)',
    'mit (?:ihren|deinen|euren|deinem|euern) freund',
    'andere[sn]? (?:rezepte|videos)',
    'zum rezept',
    'rezept (?:findest|findet|gibt)',
    'guten appetit(?=[^a-z]*$)',
    'verantwortungsbewusst',
    'responsibly',
    'lasst? (?:es )?(?:dir|euch|mir|gern)(?! zeit)',
    'anzeige',
    'werbung',
    'rabatt',
    'kochbuch',
    'gefallt',
    'daumen hoch',
    // "Hamuru kanal kanal çizin" is a step.
    '(?<!kanal )kanal(?! kanal|lar|li)',
  ]
    .map((p) => `(?:^|[^a-z])${p}`)
    .join('|'),
);

// "Bardak: 200 ml", "1 cup = 240 ml": how big the cup is, not an ingredient.
export const CUP_SIZE =
  /^(?:kullandigim |benim )?(?:su|cay|kahve|turk kahvesi)? ?(?:bardag[a-z]*|bardak|fincan[a-z]*|kasi[gk][a-z]*)(?:\s*|\s+[a-z]+\s*[:=]\s*)[:=]?\s*\(?\d+\s*(?:ml|cc|gr?)(?![a-z])|(?:olcu(?:m|su|muz|leri)?|olculer)(?![a-z]).*\d|^(?:\(|1 |bir )?(?:\d )?(?:su bardagi|cay bardagi|bardak|cup|tasse)[^=]*=\s*\d/;

// ---------------------------------------------------------------- dishes and sentences

export const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;

export const plain = (f: string) =>
  f
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9'&+/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const DISH =
  /(?:corba|kofte|borek|kek(?![a-z]{3})|kurabiye|salata|pilav|pasta|makarna|tatli|pogaca|ekmek|kebap|dolma|sarma|helva|recel|omlet|pankek|kahve|limonata|tavuk|kavurma|tava|asure|muhallebi|puding|cheesecake|kuchen|torte|suppe|salat|auflauf|brot|kekse|curry|gulasch|pfanne|nudel|schnitzel|toast|lasagne|lasagna|pizza|cake|cookies?|soup|stew|bread|pie(?![a-z])|muffins?|cupcakes?|brownies?|chicken|salad|sauce|dip(?![a-z])|latte|smoothie|cocktail|lemonade|tacos?|burger|rice(?![a-z])|noodles?|pancakes?|pavlova|tiramisu|mousse|waffel|omelett|guac|crumble|tart(?![a-z]{3})|snack|dessert|meatball|patties|fritters?|sandwich|sandvic|wrap(?![a-z])|risotto|paella|quiche|gratin|knodel|klose|frikadelle|bulette|strudel|platzchen|gugelhupf|brotchen|spatzle|gozleme|pide(?![a-z])|lahmacun|manti|menemen|baklava|kunefe|revani|sutlac|gullac|lokum|simit|krep|waffle|granola|porridge|hummus|humus(?![a-z])|tursu|margarita|martini|mojito|fizz(?![a-z])|spritz|karamel sos|sirup|pesto|eintopf|bowl(?![a-z])|roll(?![a-z])|rolls)/;

/** Talk about the dish rather than its name. "Karıştır" is an order, although it ends like "lezzetlidir". */
export const SENTENCE =
  /^(?:dies(?:er|e|es|en)|this)(?![a-z])|(?:^|[^a-z])(?:schmeckt|schmecken|kaldi|bayildi|yok boyle|boyle bir|herkes|ich|sie|ihrer|ihre|wird|werden|haben|habt|jeder|man|mir|dir|uns|unser|du|ihr|wir|dich|dein|deine|euch|heute|bist|hast|ist|sind|hat|i|i'm|you|your|we|my|these|it|is|are|was|if|so|ben|biz|siz|bugun|bunu|cok|yaptim|yaptik|oldu|neden|nasil|icin|serves|makes|[a-z]+(?:bilirim|iyorum|uyorum|siniz|sunuz|misin)|(?!(?:karistir|dinlendir|yerlestir|mayalandir|paylastir|serpistir|doldur|dondur|kizdir|yedir|birlestir)(?![a-z]))[a-z]{4,}(?:dir|dur|tir|tur))(?![a-z])/;
