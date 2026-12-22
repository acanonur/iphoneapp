/**
 * Natural-language quick-add for calendar entries.
 *
 * "dinner with Mia friday 8pm @ Mama Trattoria" becomes a titled event on the
 * coming Friday from 20:00 to 21:00 at Mama Trattoria. Understands English,
 * Turkish and German.
 *
 * When in doubt it leaves the text alone. What is not understood stays a to-do
 * with every word still in it. What is wrongly taken for a date loses words,
 * and lands on a day nobody meant.
 *
 * Pure and offset-explicit: the caller passes `now` plus the device's UTC offset,
 * so the same input parses identically on the phone and on the server.
 */

import { fromWallClock, wallClock, type UtcOffset } from './localTime.js';

export type ParseConfidence = 'none' | 'low' | 'high';

export interface EventDraft {
  title: string;
  /** Epoch ms, or null when nothing date-like was found. */
  startsAt: number | null;
  endsAt: number | null;
  allDay: boolean;
  location: string | null;
  confidence: ParseConfidence;
  /** The substrings that were understood as date/time/location, for highlighting. */
  matched: { text: string; kind: string }[];
}

export interface QuickAddOptions {
  /** "Now" as epoch ms. Defaults to Date.now(). */
  now?: number;
  /** Minutes east of UTC for the user's zone, e.g. 120 for Europe/Berlin in summer. */
  utcOffsetMinutes?: UtcOffset;
  /** Day/month order for dates with a slash when the numbers don't settle it. */
  dateOrder?: 'dmy' | 'mdy';
  /** Minutes to use when a start time is given without an end. */
  defaultDurationMinutes?: number;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

/** Weekday names → 0-6 (Sunday first, matching Date#getUTCDay). */
const WEEKDAYS: Record<string, number> = {
  sunday: 0, pazar: 0, sonntag: 0,
  monday: 1, mon: 1, pazartesi: 1, pzt: 1, montag: 1,
  tuesday: 2, tue: 2, tues: 2, salı: 2, sali: 2, dienstag: 2,
  wednesday: 3, wed: 3, weds: 3, çarşamba: 3, carsamba: 3, mittwoch: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, perşembe: 4, persembe: 4, donnerstag: 4,
  friday: 5, fri: 5, cuma: 5, freitag: 5,
  saturday: 6, cumartesi: 6, cmt: 6, samstag: 6, sonnabend: 6,
};

/** Short names that are also words: "so", "do", "sun cream", "sat" is Turkish for "sell". */
const SHORT_WEEKDAYS: Record<string, number> = {
  so: 0, sun: 0, paz: 0, mo: 1, di: 2, sal: 2, mi: 3, çar: 3, do: 4, per: 4, fr: 5, cum: 5, sa: 6, sat: 6,
};

const ALL_WEEKDAYS = { ...WEEKDAYS, ...SHORT_WEEKDAYS };

/** Not "ara" and "eki", though calendars print them: "ara" is Turkish for "call". */
const MONTHS: Record<string, number> = {
  january: 1, jan: 1, ocak: 1, januar: 1, oca: 1,
  february: 2, feb: 2, şubat: 2, subat: 2, februar: 2, şub: 2,
  march: 3, mar: 3, mart: 3, märz: 3, maerz: 3,
  april: 4, apr: 4, nisan: 4, nis: 4,
  may: 5, mayıs: 5, mayis: 5, mai: 5,
  june: 6, jun: 6, haziran: 6, juni: 6, haz: 6,
  july: 7, jul: 7, temmuz: 7, juli: 7, tem: 7,
  august: 8, aug: 8, ağustos: 8, agustos: 8, ağu: 8,
  september: 9, sep: 9, sept: 9, eylül: 9, eylul: 9, eyl: 9,
  october: 10, oct: 10, ekim: 10, oktober: 10, okt: 10,
  november: 11, nov: 11, kasım: 11, kasim: 11, kas: 11,
  december: 12, dec: 12, aralık: 12, aralik: 12, dezember: 12, dez: 12,
};

/** Word → offset in days from today. */
const RELATIVE_DAYS: Record<string, number> = {
  today: 0, bugün: 0, bugun: 0, heute: 0,
  tomorrow: 1, tomorow: 1, tommorow: 1, tommorrow: 1, tomoz: 1, tmrw: 1, tmr: 1, '2moro': 1, '2morrow': 1, yarın: 1, yarin: 1, morgen: 1,
  'day after tomorrow': 2, 'öbür gün': 2, 'obur gun': 2, öbürgün: 2, oburgun: 2, übermorgen: 2, uebermorgen: 2,
};

/** "in two weeks". An hour is never said this way. */
const COUNTS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4,
  einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4,
  bir: 1, iki: 2, üç: 3, dört: 4,
};

type Part = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night' | 'midnight';

/** The hour a reasonable person means by a vague time of day, and when it is over. */
const PART_HOURS: Record<Part, [from: number, until: number]> = {
  morning: [9, 12], noon: [12, 14], afternoon: [15, 18], evening: [19, 24], night: [21, 28], midnight: [24, 24],
};

/** The first and the last hour that people say with it. "take 2 tonight" is not at two in the morning. */
const SAID_WITH: Record<Part, [from: number, to: number]> = {
  morning: [4, 11], noon: [11, 14], afternoon: [12, 18], evening: [17, 23], night: [19, 23], midnight: [24, 24],
};

/** Parts of the day that count on their own. */
const CLEAR_PARTS: Record<string, Part> = {
  noon: 'noon', midday: 'noon', tonight: 'evening', akşama: 'evening', aksama: 'evening',
  'öğleden sonra': 'afternoon', 'ogleden sonra': 'afternoon', 'gece yarısı': 'midnight',
};

/** These do unless they describe the next word: "akşam yemeği" is a dinner, "gece kremi" a cream. */
const TURKISH_PARTS: Record<string, Part> = {
  sabah: 'morning', öğle: 'noon', ogle: 'noon', öğlen: 'noon', oglen: 'noon', akşam: 'evening', aksam: 'evening', gece: 'night',
};

/** These do next to a time or date: "8 abends", "früh um 7". */
const GERMAN_PARTS: Record<string, Part> = {
  früh: 'morning', morgens: 'morning', vormittags: 'morning', mittags: 'noon', nachmittags: 'afternoon', abends: 'evening', nachts: 'night',
};

/** These do right behind a day, or after a word like "this". There are also date nights, and morning coats. */
const OTHER_PARTS: Record<string, Part> = {
  morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night', midnight: 'midnight',
  sabahı: 'morning', akşamı: 'evening', aksami: 'evening', gecesi: 'night',
  morgen: 'morning', vormittag: 'morning', mittag: 'noon', nachmittag: 'afternoon', abend: 'evening', nacht: 'night', mitternacht: 'midnight',
};

const PARTS = { ...CLEAR_PARTS, ...TURKISH_PARTS, ...GERMAN_PARTS, ...OTHER_PARTS };

/** "halb 9" and "quarter past 8", in minutes from the hour that is named. */
const SPOKEN_MINUTES: Record<string, number> = {
  halb: -30, 'viertel vor': -15, 'viertel nach': 15, dreiviertel: -15,
  'half past': 30, 'quarter to': -15, 'quarter past': 15,
};

// ---------------------------------------------------------------------------
// Patterns. They are matched against lower case.
// ---------------------------------------------------------------------------

/** Any of these words, the longest first: "day after tomorrow" is not "tomorrow". */
const anyOf = (words: Record<string, unknown>): string =>
  Object.keys(words)
    .sort((a, b) => b.length - a.length)
    .join('|');

/** Where a word begins and ends. `\b` does not know "ü" or "ş", and "friday's" is something else than "friday". */
const BEGIN = '(?<![\\p{L}\\p{N}])';
const END = "(?![\\p{L}\\p{N}]|['’]\\p{L})";
/** Where a number begins that is neither the rest of another one nor a price. */
const NUMBER = '(?<![\\p{L}\\p{N}.,:/+#€$£₺-]|[€$£₺]\\s)';
const DASH = '[-–—]';
const UNTIL = `(?:${DASH}|(?:to|until|till|through|thru|bis)(?=\\s))`;
/** What Turkish puts behind a time: 14:00'te, 14:00 gibi. */
const AT = "(?:['’]?(?:de|da|te|ta))?";
const ABOUT = `(?:\\s+(?:gibi|civarı(?:nda)?|sularında)${END})?`;

/** 9, 9:30, 9.30, 9pm, 9 Uhr, 9 Uhr 30. */
const clock = (n: 1 | 2): string =>
  `(?<hour${n}>\\d{1,2})(?:(?<point${n}>[:.])(?<minute${n}>[0-5]\\d)|(?!/\\d))(?!\\d|[:.,]\\d)` +
  `(?:\\s*(?<mark${n}>am|pm|a\\.m\\.?|p\\.m\\.?|öö|ös|uhr(?:\\s+(?:15|30|45)(?!\\d|[:./]\\d|[\\s.-]*(?:${anyOf(MONTHS)})(?!\\p{L})))?|(?<=:\\d\\d\\s*)h(?:rs?)?)${END})?`;

const CLOCK_RANGE = new RegExp(
  `${NUMBER}(?:(?<lead>from|von|between|zwischen|at|um|saat)\\s+)?${clock(1)}\\s*` +
    `(?<joint>${UNTIL}|(?:and|und|ile|ila|ve)(?=\\s))\\s*${clock(2)}${AT}${END}${ABOUT}(?<between>\\s+arası(?:nda)?${END})?`,
  'gu',
);
const TIME_LEAD = '(?:(?<lead>at|um|saat|gegen|around|circa|ca\\.?|etwa|@)\\s*)?';
const CLOCK_TIME = new RegExp(`${NUMBER}${TIME_LEAD}(?:(?<spoken>${anyOf(SPOKEN_MINUTES)})\\s+)?${clock(1)}${AT}${END}${ABOUT}`, 'gu');
/** An hour with nothing but a small word to say that it is one: "at 5", "5'te", "5 o'clock". Not "um 5 vor 12". */
const LOOSE_HOUR = new RegExp(
  `${NUMBER}${TIME_LEAD}(?<hour1>\\d{1,2})(?!\\d|[.,:/]\\d|\\s*${DASH}\\s*\\d|\\s+(?:vor|nach|past)\\s+\\d)(?<half>\\s*buçuk)?(?<suffix>['’]?(?:de|da|te|ta))?${END}${ABOUT}(?<oclock>\\s*o['’]?clock${END})?`,
  'gu',
);

/** Such an hour right behind a day. It is only read once the day is known. */
const HOUR_BEHIND = new RegExp(`^[\\s.,]+${LOOSE_HOUR.source}`, 'u');
/**
 * A short name and an hour, with a small word of the same language between them:
 * "Fr um 8", "sat at 10", "per saat 9". So not "call Mo at 5" or "what to do at 5".
 */
const SHORT_DAY_AND_HOUR =
  /^(?:(?:so|mo|di|mi|do|fr|sa)[\s.,]+(?:um|gegen)|(?:sun|sat)[\s.,]+(?:at|around|@)|(?:paz|sal|çar|per|cum)[\s.,]+(?:saat|\d))/u;
/** Written small, these are more than the short name of a day: "so gegen 18 Uhr", "so 3pm works", "do 5pm instead". */
const A_WORD_AFTER_ALL = /^(?:so\s+(?:um|gegen|ab|zwischen)\s|(?:so|do)\s+\d{1,2}(?:[:.]\d\d)?\s*[ap]\.?m)/;
const ENGLISH_DO = /(?:^|\s)(?:to|i|we|you|they|can|could|should|will|would|must|lets|let['’]s|please|not|never|just|also|what|how|and|or)\s+do$/i;
const SHORT_DAY_AND_WEEKS = /^(?:(?:mo|di|mi|do|fr|sa)[\s.,]+in\s+\S+\s+wochen?|(?:sun|sat)[\s.,]+in\s+\S+\s+weeks?)(?!\p{L})/u;

/** What makes the number before it an amount. */
const UNITS = [
  'kgs?|gr?|grams?|gramm|mg|kilos?|lt?|ltr|lit(?:er|re)s?|ml|cl|dl|[ckm]?m|m[²2]|inch|zoll|%|percent|prozent|°c?',
  'cups?|tsp|tbsp|el|x|times|mal|kez|kere|defa|stück|stk|packs?|packung(?:en)?|pakete?|adet|tane|bottles?|flaschen?|cans?|dosen?|box(?:es)?|bags?|pieces?',
  'people|persons?|personen|leute|kişi(?:lik)?|kids|kinder|guests|gäste|points?|punkte',
  '[€$£₺]|euros?|eur|usd|dollars?|pounds?|gbp|chf|tl|lira|cents?|ct',
  'h|hrs?|hours?|std|stunden?|saat(?!\\s*\\d)|mins?|minutes?|minuten?|dk|dakika|days?|tagen?|tage|gün|weeks?|wochen?|hafta|months?|monate?n?|ay|years?|jahren?|jahre|yıl',
].join('|');
const AMOUNT = new RegExp(`^\\s*(?:(?:buçuk\\s*)?(?:${UNITS}))(?![\\p{L}\\p{N}])`, 'u');
/** What makes the number behind it a name. */
const LABEL = new RegExp(
  `${BEGIN}(?:room|raum|zimmer|oda|saal|salon|chapters?|kapitel|bölüm|pages?|seiten?|sayfa|sizes?|größe|groesse|beden|ages?|number|nummer|numara|nr|no|version|ios|ipados|macos|android|windows|bus|tram|line|linie|hat|gate|platform|gleis|peron|flat|apartment|apt|house|haus|daire|kat|floor|level|unit|lessons?|lektion|ders|episodes?|folge|staffel|season|sezon|part|teil|block|exit|step|route|channel|kanal|formula|formel)\\.?\\s+$`,
  'u',
);
/** With these around, 12.50 is money. */
const MONEY = new RegExp(
  `${BEGIN}(?:(?:pay|paid|costs?|prices?|owes?|send|give|refund|transfer|kostet|kosten|preis|gib|kira|fiyatı?)(?!\\p{L})|(?:zahl|bezahl|überweis|schuld|schick|öde|borç|gönder))`,
  'u',
);

/** And right behind these. */
const BILL = new RegExp(
  `(?:${BEGIN}(?:bills?|invoices?|receipts?|tickets?|fines?|fees?|deposit|rent|tip|total|cash|miete|kaution|betrag|summe|aidat|hesap|harçlık|bahşiş|(?:fatura|fiş|makbuz|bilet|ücret|ceza)\\p{L}*)` +
    `|rechnung(?:en)?|quittung|beleg|gebühr(?:en)?|strafzettel|geld)\\s+$`,
  'u',
);

/** What Turkish does to a word that the one before describes: "akşam yemeği", "pazar kahvaltısı". */
const DESCRIBED = /^\s+(?!(?:sabahı|akşamı|aksami|gecesi)(?!\p{L}))\p{L}*[ıiuü](?!\p{L})/u;
const TURKISH_DAYS = /^(?:pazar|pazartesi|salı|sali|çarşamba|carsamba|perşembe|persembe|cuma|cumartesi)$/;

const NEXT = 'next|gelecek|nächsten|naechsten|nächste|nächster';
const COMING = '(?<=^\\s*|(?:this|the|on)\\s+)coming|kommenden|önümüzdeki|onumuzdeki';
const IS_NEXT = new RegExp(`${BEGIN}(?:${NEXT})\\s+$`, 'u');
const IS_COMING = new RegExp(`${BEGIN}(?:${COMING})\\s+$`, 'u');
const NEXT_WEEK = 'next week|(?:nächste|naechste|kommende)[nr]? woche|gelecek hafta|önümüzdeki hafta|haftaya';
const MANY = `(?:\\d{1,3}|${anyOf(COUNTS)})`;
/** The parts that German writes in one word with the day: "Freitagabend". */
const JOINED_PARTS = 'früh|morgen|vormittag|mittag|nachmittag|abend|nacht';
const GERMAN_DAYS = 'montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag';
/** Also right behind the day it is written in one word with. */
const PART_WORD = new RegExp(`(?:${BEGIN}|(?<=${GERMAN_DAYS}))(?<part>${anyOf(PARTS)})${END}`, 'gu');
const PART_BEHIND = new RegExp(`^\\s+(?!tonight)(?:${anyOf(PARTS)})${END}`, 'u');

const DAY_WORD = new RegExp(
  `${BEGIN}(?:(?<relative>${anyOf(RELATIVE_DAYS)})${END}` +
    `|in\\s+(?<count>${MANY})\\s+(?:(?<days>days?|tagen?)|weeks?|wochen?)${END}(?!\\s+(?:or|oder)\\s)(?:['’]?\\s+time(?!\\s+to)${END})?` +
    `|(?<count2>${MANY})\\s+(?:(?<days2>gün)|hafta)\\s+sonra${END}` +
    `|(?:(?:in\\s+der\\s+)?(?<week>${NEXT_WEEK})\\s+(?:on\\s+|am\\s+)?)?(?<weekday>${anyOf(ALL_WEEKDAYS)})` +
    `(?:(?<always>s|ları|leri|\\s+günleri)${END}|(?:\\s+günü(?:ne)?)?${END}(?:\\.(?=[\\s,]|$))?(?:\\s+(?:of\\s+|(?:in\\s+)?der\\s+)?(?<week2>${NEXT_WEEK})${END})?|(?=(?:${JOINED_PARTS})${END})))`,
  'gu',
);
const A_WEEKDAY = new RegExp(`${BEGIN}(?:${anyOf(WEEKDAYS)})${END}`, 'u');
/** The hour in "um 5 Mo", "akşam 7 cum" and "abends Fr" is only read once the day is known. */
const HOUR_BEFORE = new RegExp(
  `(?:^|\\s)(?:(?:at|around|um|gegen|saat|${anyOf(TURKISH_PARTS)})\\s+\\d{1,2}(?:['’]?[dt][ae])?|\\d{1,2}['’]?[dt][ae]|${anyOf(GERMAN_PARTS)})\\s+$`,
  'u',
);
/** All there may be between "friday" and "in two weeks". */
const PAIRED = /^,?\s+(?:(?:on|am|from)\s+)?$/;

const ISO_DATE = new RegExp(`${NUMBER}(?<year>\\d{4})-(?<month>\\d{1,2})-(?<day>\\d{1,2})(?![\\d-])`, 'gu');
/** 24.12. or 24.12.2026 or 12/24, and 24.-27.12. */
const NUMERIC_DATE = new RegExp(
  `${NUMBER}(?:(?<first>\\d{1,2})\\.?\\s*(?:${DASH}|bis|und)\\s*)?(?<a>\\d{1,2})(?<mark>[./])(?<b>\\d{1,2})(?:\\k<mark>(?<year>\\d{4}|\\d{2}))?(?!\\d)(?<dot>\\.)?(?!\\d|[:.,/]\\d)(?:['’](?:de|da|te|ta))?${END}`,
  'gu',
);
const YEAR = '(?:\\s*,?\\s*(?<year>\\d{4})(?![\\d:.]\\d|\\d))?';
const NTH = '(?:\\.|st|nd|rd|th)?';
/** Between a day and its month: "16 august", "16th of august", "16-aug". */
const OF = `(?:${NTH}\\s*(?:of\\s+)?|-)`;
/** 16 august, 16. August, 16-Aug-2027, 3-5 january, from the 3rd to the 5th of january. */
const DAY_AND_MONTH = new RegExp(
  `${NUMBER}(?:(?<first>\\d{1,2})${NTH}\\s*(?:${UNTIL}|[/&]|and|und|ve|ile|ila)\\s*(?:(?:the|zum|dem|den)\\s+)?)?(?<day>\\d{1,2})${OF}(?<month>${anyOf(MONTHS)})(?:['’]?(?:de|da|te|ta))?${END}(?:\\.(?=[\\s,]|$))?(?:-(?=\\d{4}))?${YEAR}`,
  'gu',
);
/** august 16, which only English says: in Turkish and German the number would count what comes next. */
const ENGLISH_MONTHS = 'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept?|october|oct|november|nov|december|dec';
const MONTH_AND_DAY = new RegExp(
  `${BEGIN}(?<month>${ENGLISH_MONTHS})\\.?\\s+` +
    `(?<day>\\d{1,2})(?:st|nd|rd|th)?${END}(?!\\d|[:.]\\d)(?:\\s*(?:${UNTIL}|/)\\s*(?<last>\\d{1,2})(?!\\d|[:.]\\d|${OF}(?:${anyOf(MONTHS)})${END}))?${YEAR}`,
  'gu',
);
/** An hour comes behind these. "2 saat" are two hours, though, and a day may come behind them. */
const NO_DAY_BEHIND = new RegExp(`(?:^|\\s)(?:at|@|um|(?<!\\d\\s+)saat|(?:${ENGLISH_MONTHS})\\.?)\\s+$`, 'u');
/** "from 3 to 10 january" counts days. In "from 9 to 5 january 14" the month has a day of its own. */
const MONTH_BEHIND = new RegExp(
  `^\\s*(?:of\\s+)?(?!(?:${ENGLISH_MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?${END}(?![:.]\\d))(?:${anyOf(MONTHS)})${END}`,
  'u',
);

/** on the 24th, am 24., ayın 24'ü. */
const DAY_OF_MONTH = new RegExp(
  `${BEGIN}(?:(?:on\\s+)?the\\s+(?<day>\\d{1,2})(?:st|nd|rd|th)${END}|(?:am|on)\\s+(?<day2>\\d{1,2})\\.(?!\\S)|ayın\\s+(?<day3>\\d{1,2})['’]\\p{L}+)`,
  'gu',
);

const DURATION = new RegExp(
  `${NUMBER}(?:(?:for|für|fuer)\\s+)?(?<count>\\d{1,3}(?:[.,]\\d+)?)\\s*(?:(?<hours>hours?|hrs?|h|saat|stunden?|std)${END}(?:\\s*(?:and\\s+|und\\s+)?(?<rest>\\d{1,2})\\s*(?:minutes?|mins?|dakika|dk|minuten?)${END})?|(?:minutes?|mins?|dakika|dk|minuten?)${END})(?:\\s+(?:long|lang|boyunca)${END})?` +
    `(?!\\s+(?:before|after|early|earlier|late|later|ago|vor|vorher|nach|danach|später|önce|sonra|kala|geç))`,
  'gu',
);

/** The words that go with a date or time, and mean nothing once it is gone. */
const leads = (words: string): RegExp => new RegExp(`${BEGIN}(?:(?:${words})\\s+)+$`, 'u');
const WEEKDAY_LEADS = `on|this|am|den|diesen|bu|${NEXT}|${COMING}`;
const LEADS: Record<string, RegExp> = {
  date: leads('on|the|am|de[rnm]'),
  weekday: leads(WEEKDAY_LEADS),
  daypart: leads('this|in the|at|on|am|in der|gegen|bu'),
};
/** "am Fr", "in zwei Wochen Fr" and "next week sat". */
const SHORT_DAY_LEADS = leads(`${WEEKDAY_LEADS}|wochen?|weeks?`);
/** Behind "this" and "next", "sat" and "sun" are days as well, but not in these. */
const SUN_THINGS = /^\s+(?:cream|screen|hats?|glasses|loungers?|navs?|exposure|protection|dried|tan)(?!\p{L})/u;
/**
 * Words that say more than when: "return the books by friday", "yoga every
 * friday". A plan has no place for that, so it stays in the title, date and all.
 */
const TELLING = new RegExp(
  `${BEGIN}(?:(?:by|for|to|until|till|through|thru|before|after|from|about|due|starting|every|every other|each|bis|bis zum|zum|vor|nach|ab|von|vom|für|fuer|jeden|jede|jedes|her|and|und|ve|or|oder|veya|ya da|yada)\\s+(?:(?:the|den|dem|der|next|nächsten|kommenden|this|diesen)\\s+)?)$`,
  'u',
);
const TELLING_BEHIND = new RegExp(`^\\s+(?:kadar|önce|sonra|itibaren)${END}`, 'u');
const JOINT = `(?:[/&+,]|${UNTIL}|(?:and|und|ve|or|oder|veya|ya da|yada|ile)(?=\\s))`;
const AND_THEN = new RegExp(`^\\s*${JOINT}\\s*(?:(?:zum|the|de[rnm])\\s+)?`, 'u');
/** "friday and saturday", "24.12.-27.12.", "8:00 and 20:00": a plan has one of them, the title says the rest. */
const MORE_DAYS = new RegExp(
  `${AND_THEN.source}(?:(?:${anyOf(ALL_WEEKDAYS)}|${anyOf(RELATIVE_DAYS)})${END}|\\d{1,2}(?:\\.(?:0?[1-9]|1[0-2])(?!\\d)|/\\d)|\\d{1,2}${OF}(?:${anyOf(MONTHS)})${END}|(?:${ENGLISH_MONTHS})\\s+\\d|\\d{4}-\\d)`,
  'u',
);
/** "Mo, Mi, " and "Di/", in front of the day that has the time behind it. */
const DAYS_BEFORE = new RegExp(`${BEGIN}(?:${anyOf(ALL_WEEKDAYS)})\\.?\\s*(?:[/&+,]|${DASH})\\s*$`, 'u');
const MORE_TIMES = new RegExp(`^\\s*${JOINT}\\s*\\d{1,2}(?:[:.]\\d\\d(?!\\.?\\d)|\\s*(?:am|pm|uhr)${END})`, 'u');
/** All there may be between two things that belong together: "friday at 9.30", "8 in the evening". */
const NOTHING_MUCH = /^(?:[\s,;:()–—-]|(?:on|at|am|um|the|in|de[rnm]|this|bu|saat|gegen|from|von|around)(?=\s))*$/;

/** "heute morgen" and "freitag morgen" are mornings. On its own, "morgen" is tomorrow. */
const IN_THE_MORNING = new RegExp(`(?:^|\\s)(?:heute|gestern|am|jeden|nächsten|${GERMAN_DAYS})\\s*$`, 'u');
/** "since friday", "seit gestern 15 Uhr". */
const SINCE = /(?:^|\s)(?:since|seit)\s+(?:\S+\s+)?$/;
/** "a friday", "last friday" and "a week from friday" are not the coming one. */
const SOME_OTHER = new RegExp(
  `${BEGIN}(?:an?|ein|eine|einen|einem|einer|bir|last|past|(?:letzte|vorige|vergangene)[mnrs]?|geçen|good|guten|haftaya|(?:pazar|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|yarın)[dt][ae]n` +
    `|(?<!(?:every|for|in)\\s+)${MANY}\\s+(?:weeks?|fortnight)(?:\\s+(?:from|after|before|on))?|days?\\s+(?:from|after|before)|(?:tage?|wochen?)\\s+(?:nach|vor))\\s+$`,
  'u',
);
/** Neither are "the first friday" and "öbür cuma", nor Black Friday and Frau Freitag. */
const SOME_OTHER_WEEKDAY = new RegExp(
  `${BEGIN}(?:some|any|first|second|third|following|irgendein(?:en)?|(?:erste|zweite|dritte|vierte)[rn]|[1-4]\\.|[1-4](?:st|nd|rd|th)|(?:darauf)?folgenden|übernächste[nr]?|ilk|son|sonraki|öbür` +
    '|black|cyber|freaky|easter|palm|ash|maundy|shrove|schwarze[rn]|kara|efsane|mrs?|ms|frau|herrn?)\\s+$',
  'u',
);
/** Nor "friday week" and "today in a month". But "friday week 12 plan" is. */
const SOME_OTHER_BEHIND = new RegExp(
  `^\\s+(?:week(?!\\s+\\d+(?:$|\\s(?!\\s*[ap]m)))|fortnight|but\\s+one|after(?:\\s+that|\\s*$)|darauf|in\\s+${MANY}\\s+(?:months?|years?|monat(?:en)?|jahr(?:en)?))${END}`,
  'u',
);

/** Holidays have a name, but no date here. The party and the shopping are before Christmas. */
const HOLIDAYS = [
  '(?:christmas|xmas)(?! (?:party|market|shopping|trees?|presents?|cards?|concert|play))|boxing day|easter|halloween|thanksgiving|bank holiday',
  "new year(?:['’]?s)?|nye|hogmanay|valentine['’]?s|(?:mother|father)['’]?s day|on \\S+ birthday",
  'heiligabend|weihnachten|(?:weihnachts|\\p{L}*feier|mutter|vater)tag|advent|nikolaus|dreikönig|fasching|karneval|ostern|pfingsten|himmelfahrt|(?:silvester|neujahr)\\p{L}*|an \\S+ geburtstag',
  '(?:yılbaşı|bayram|ramazan)\\p{L}*|ar[ie]fe|(?:anneler|babalar|sevgililer) günü',
].join('|');
/** Weeks and months that are not this one. The friday that goes with them is not the coming one. */
const OTHER_WEEKS = [
  '(?:first|last|next|following) (?:week|month|year)|after next|before last|fortnight|(?:days?|weeks?|months?|years?) (?:from|later)|ago',
  '(?:erste|letzte|vergangene|nächste|kommende|übernächste)[mnrs]? (?:woche|monat|jahr)|(?:tage?|wochen?|monate?|jahre?) später|woche da?rauf|kw ?\\d+',
  '(?:geçen|gelecek|önümüzdeki|sonraki|önceki|öbür|ilk|son) (?:hafta|ay|yıl|sene)|haftaya|seneye|(?:gün|hafta|ay|yıl|sene) (?:önce|sonra)',
  `(?:in|vor) (?:\\S+ ){0,3}(?:days?|weeks?|months?|years?|tagen?|wochen?|monat(?:en)?|jahr(?:en)?)|(?:after|before|nach|vor) (?:${HOLIDAYS})`,
].join('|');
const OTHER_WEEK = new RegExp(`${BEGIN}(?:${OTHER_WEEKS})${END}`, 'u');
/** What can only be a date, whether it is still to come, long gone, or does not exist. */
const DATES = [
  `\\d{1,2}${OF}(?:${anyOf(MONTHS)})|(?:${anyOf(MONTHS)})\\.?[ -](?:\\d{1,2}(?:st|nd|rd|th)?,? )?(?:19|20)\\d\\d`,
  `(?:${ENGLISH_MONTHS})\\.? \\d{1,2}(?:st|nd|rd|th)?(?!(?: ?${DASH} ?\\d{1,2})?(?:[:.]\\d| ?(?:[ap]\\.?m|uhr|${UNITS})(?!\\p{L})))`,
  '\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}(?<mark>[-/.])\\d{1,2}\\k<mark>\\d{2,4}|\\d{1,2}\\.(?:0?[1-9]|1[0-2])\\.',
].join('|');
/** "monday 21/12/2026", "Fri Jan 15" and "friday the 13th": the date tells which one it is. */
const DATE_BEHIND = new RegExp(
  `^,?\\s+(?:(?:${ENGLISH_MONTHS})\\.?\\s+\\d|(?:(?:the|de[rnm])\\s+)?(?:${DATES})${END}|(?:the|de[rnm])\\s+\\d{1,2}(?:st|nd|rd|th|\\.)${END})`,
  'u',
);
const DATE_BEFORE = new RegExp(`${BEGIN}(?:${DATES}),?\\s+$`, 'u');
/** "two weeks after 3 january", and the end of "21.12.2026 - 2.1.2027" when that has begun. */
const SOME_OTHER_DATE = new RegExp(
  `${BEGIN}(?:(?:days?|weeks?)\\s+(?:after|before)|(?:tage?|wochen?)\\s+(?:nach|vor)|(?:${DATES}|the \\d{1,2}(?:st|nd|rd|th))\\s*${UNTIL})\\s*(?:(?:zum|the|de[rnm])\\s+)?(?:(?:${anyOf(ALL_WEEKDAYS)})[\\s.,]+)?$`,
  'u',
);
const WEEKDAY_BEHIND = new RegExp(`^,?\\s+(${anyOf(WEEKDAYS)})${END}`, 'u');
const WEEKDAY_BEFORE = new RegExp(`${BEGIN}(${anyOf(ALL_WEEKDAYS)})[\\s.,(]+(?:(?:the|de[rnm])\\s+)?$`, 'u');
/**
 * Days that a text names, but that are not looked up: what is over, holidays,
 * whole weeks and months, and dates that do not exist.
 */
const TURKISH_MONTHS = 'ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık';
const OTHER_DAYS = [
  HOLIDAYS,
  OTHER_WEEKS,
  'yesterday|(?:vor)?gestern|dün|evvelsi|the other day|(?:day|night) (?:after|before)|(?:tag|abend) (?:danach|davor|zuvor)',
  '(?:first|last|next|following) (?:morning|evening|night|day|weekend)|(?:erste|letzte|vergangene|nächste)[mnrs]? (?:morgen|abend|nacht|\\p{L}*tag)|(?:geçen|sonraki|önceki|ertesi|ilk|son) (?:sabah|akşam|gece|gün)',
  'this (?:week|month|year)|diese[nrs]? (?:woche|monat|jahr)|der woche|bu (?:hafta|ay|yıl|sene)|weekends?|weekdays?|wochenenden?|werktags|wochentags|hafta ?(?:son(?:u|ları)\\p{L}*|içi)',
  `end of (?:the )?(?:week|month|year)|ende des (?:monats|jahres)|(?:monats|jahres)ende|(?:ay|yıl) sonu\\p{L}*`,
  DATES,
  `(?:in|im|early|mid|late|anfang|mitte|ende|end of) (?:${anyOf(MONTHS)})|(?:${anyOf(MONTHS)}) ayı\\p{L}*|(?:${TURKISH_MONTHS})(?:['’]?[dt]a|['’]?[dt]e| (?:sonu|başı|ortası)\\p{L}*)|january|february|october|november|december|januar|februar|oktober|dezember|şubat|ağustos`,
  "(?:(?:on|am|den) (?:the )?\\d{1,2}(?:st|nd|rd|th|\\.)|the \\d{1,2}th)(?! (?:floor|level|street|avenue|stock|etage|gleis))|[0-3]?\\d(?:st|nd|rd|th)(?= (?:(?:at|from|between|around|after|before|by|until|till) )?\\d)",
  "(?<=^)(?:[4-9]|[12]\\d|3[01])(?:st|nd|rd|th)(?! (?:birthday|anniversary|grade|floor|level|street|avenue))(?= )",
  '(?<=^)(?:[5-9]|[12]\\d|3[01])\\.(?! (?:klasse|stock|etage|geburtstag|hochzeitstag|runde|spieltag))(?= \\p{L})',
  '(?<=\\d(?: ?[ap]m)? )[0-3]?\\d(?:st|nd|rd|th)$|(?<=(?: uhr|[:.]\\d\\d| um \\d\\d?) )[0-3]?\\d\\.$',
  "[0-3]?\\d\\.(?= um \\d| \\d{1,2}(?:[:.]\\d\\d| uhr))|(?:ayın )?\\d{1,2}['’]?(?:[ıiuü]n?d[ae]|[ıiuü]nc[ıiuü])|(?:ayın )?\\d{1,2}['’]\\p{L}{1,2}nd[ae]|ayın \\d{1,2}['’]\\p{L}+|(?:pazartesi|sal[ıi]|çarşamba|carsamba|perşembe|persembe|cumartesi|cuma|yar[ıi]n)(?:y?[ae]|k[ıi]|[dt][ae]n?|n[ıi]n)",
  `${anyOf(WEEKDAYS)}|(?!morgen)(?:${anyOf(RELATIVE_DAYS)})|\\p{L}*(?:${GERMAN_DAYS})\\p{L}*|(?<=^)(?:${anyOf(WEEKDAYS)}|tomorrow)['’]s|so (?:um|gegen) \\d+`,
  `(?:${anyOf(SHORT_WEEKDAYS)})\\.?\\s*(?:[/&+,]|${DASH}|und|bis|and|ve)\\s*(?:${anyOf(SHORT_WEEKDAYS)})`,
].join('|');
const OTHER_DAY = new RegExp(`${BEGIN}(?:${OTHER_DAYS})${END}`, 'u');
/** "Do Elternabend 19 Uhr" is on a Thursday, though only the reader can tell. "Do homework 18:00" is not. */
const LONELY_SHORT_DAY =
  /(?<!\S)(?:(?:So|Mo|Di|Mi|Do|Sa)\.?|Fr)\s+\p{Lu}|^(?:[Mm]o|[Dd]i|[Mm]i|[Ff]r|[Ss]at?|[Ss]un|[Pp]az|[Çç]ar|[Pp]er(?!\s+(?:e-?)?(?:[Mm]ail|[Pp]ost|[Tt]elefon|[Ww]hats))|[Cc]um)\s+[\p{L}\d]|^(?:So|Mo|Di|Mi|Do|Sa)\.?\s+(?:ab|nach|vor|bis)\s|(?<!\S)(?:(?:So|Mo|Di|Mi|Do|Fr|Sa)[.,]?\s+\d{1,2}\.(?!\d)|(?:[Pp]az|[Ss]al|[Çç]ar|[Pp]er|[Cc]um)\s+\d)|^(?:so|do)\s.*\suhr|(?<=\S\s+)(?:So|Mo|Di|Mi|Do|Sa|Fr(?!\.))(?!\p{L}|\s+at\s)|^(?:So|Mo|Di|Mi|Do|Fr|Sa|[Ss]at|[Ss]un)\s*[:,–—-]|(?<=\S\s+)(?:[Ss]at|[Ss]un)\s+(?:after|before|by|from|until|till|around|\d)|(?<=\d(?:\s*[ap]m)?\s+)(?:[Ss]at|[Ss]un|[Pp]az|[Çç]ar|[Cc]um)(?!\p{L})/u;
const SAYS_TODAY = new RegExp(`${BEGIN}(?:tonight|akşama|aksama|(?:this|bu)\\s+(?:${anyOf(PARTS)}))${END}`, 'u');

/** The "am" in "um 7 am Bahnhof" is German, and an "on". */
const GERMAN_AM = new RegExp(
  `(?<=${BEGIN}(?:(?:um|gegen|bus|tram|linie|gleis|zimmer|raum|haus|flat)\\s+\\d{1,2}(?:[:.]\\d\\d)?|(?:1[3-9]|2[0-4])(?:[:.]\\d\\d)?|uhr)\\s+)am(?=\\s+\\p{L})|(?<=\\d\\s+)am(?=\\s+(?:${GERMAN_DAYS}|\\d{1,2}\\.))`,
  'gu',
);

/** The days in these are names: monday.com, Straße des 17. Juni, 19 Mayıs Mahallesi. */
const ADDRESS = new RegExp(
  '(?<!\\S)\\S*(?:www\\.|://|@[\\p{L}\\p{N}-]+\\.\\p{L}{2}|\\p{L}\\.(?:com|org|net|info|io|app|dev|shop|online|co|uk|de|ch|eu|tr)(?![\\p{L}\\p{N}]))\\S*' +
    `|(?:stra(?:ß|ss)e|str\\.|platz|allee)\\s+(?:des|der|d\\.)\\s+\\d{1,2}\\.\\s*(?:${anyOf(MONTHS)})${END}` +
    `|${NUMBER}\\d{1,2}\\s+(?:${anyOf(MONTHS)})\\s+(?:şehitler\\s+)?(?:(?:mah|cad|sok|sk|sokak)${END}|(?:mahallesi|caddesi|sokağı|bulvarı|meydanı|köprüsü|parkı|stadı|stadyumu|(?:ilk|orta)?okulu|lisesi|üniversitesi|hastanesi)\\p{L}*)`,
  'gu',
);

/** What people do at eight in the evening, in the morning, and at whatever time the ticket says. */
const EVENING_THINGS = new RegExp(
  `${BEGIN}(?:(?:dinner|supper|drinks|party|cinema|movies?|film|concert|theat(?:re|er)|opera|gig|parti|\\p{L}*(?:(?<!sonn)abend|feier))(?!\\p{L})|(?:(?:abend|nacht)(?:essen|brot|kurs|schule|schicht|spaziergang|vorstellung)|kino|konzert|yeme[kğ]|iftar|sinema|konser|tiyatro|maç))`,
  'u',
);
/** These may also be a child's birthday, or the shopping for them, at eleven in the morning. */
const PARTY = /party|feier|parti|(?:abend|nacht)essen/;
const MORNING_THINGS = new RegExp(`${BEGIN}(?:wake|get up|alarm|breakfast|brunch|sunrise|aufstehen|wecker|frühstück|kahvaltı|uyan|kalk)`, 'u');
const TICKETS = new RegExp(`${BEGIN}(?:(?:flights?|trains?|zug|tren)(?!\\p{L})|(?:airport|flug|uçak|uçuş|havaalanı))`, 'u');

// ---------------------------------------------------------------------------
// The text, and what has been understood of it
// ---------------------------------------------------------------------------

interface Span {
  start: number;
  end: number;
}

type Found = Span & { groups: Record<string, string | undefined> };

class Reading {
  /** For looking things up: lower case without addresses, and every letter still in its place. */
  readonly lower: string;
  readonly matched: EventDraft['matched'] = [];
  /** Whether there is a date in it that is over, or cannot be. */
  hasOtherDay = false;
  /** Whether it goes on until another day, but nobody can tell from which: "fri 6pm to 3 jan". */
  isUnclear = false;
  private readonly understood: boolean[];
  private readonly inTitle: boolean[];

  constructor(readonly text: string) {
    // The usual lower case of "İ" is two characters, which would move the rest.
    this.lower = text
      .replace(/İ/g, 'i')
      .toLowerCase()
      .replace(GERMAN_AM, 'on')
      .replace(ADDRESS, (address) => '_'.repeat(address.length));
    this.understood = new Array<boolean>(text.length).fill(false);
    this.inTitle = new Array<boolean>(text.length).fill(true);
  }

  /** The last words before this. No pattern looks further back, and a long text is read as fast as a short one. */
  before({ start }: Span): string {
    return this.lower.slice(Math.max(0, start - 60), start);
  }

  after({ end }: Span): string {
    return this.lower.slice(end);
  }

  around({ start, end }: Span): string {
    return `${this.lower.slice(0, start)} ${this.lower.slice(end)}`;
  }

  /** Matches of a pattern in what has not been understood yet. What has been so "since friday" is no plan. */
  *all(pattern: RegExp): Generator<Found> {
    pattern.lastIndex = 0;
    for (let match = pattern.exec(this.lower); match; match = pattern.exec(this.lower)) {
      const span = { start: match.index, end: match.index + match[0].length };
      const next = pattern.lastIndex;
      if (this.isNew(span) && !SINCE.test(this.before(span))) yield { ...span, groups: match.groups ?? {} };
      pattern.lastIndex = next;
    }
  }

  /** Whether nothing of this has been understood yet. */
  isNew({ start, end }: Span): boolean {
    return !this.understood.slice(start, end).includes(true);
  }

  /** Whether these two stand next to each other. */
  areTogether(one: Span, other: Span): boolean {
    const [first, second] = one.start < other.start ? [one, other] : [other, one];
    return NOTHING_MUCH.test(this.lower.slice(first.end, second.start));
  }

  /** Whether something understood comes right behind this. */
  isFollowed({ end }: Span): boolean {
    const next = this.understood.indexOf(true, end);
    return next >= 0 && NOTHING_MUCH.test(this.lower.slice(end, next));
  }

  /** Whether this stands next to something that is understood. */
  isBeside(span: Span): boolean {
    const last = span.start > 0 ? this.understood.lastIndexOf(true, span.start - 1) : -1;
    return this.isFollowed(span) || (last >= 0 && NOTHING_MUCH.test(this.lower.slice(last + 1, span.start)));
  }

  /** Whether something understood comes right before this. */
  isBehind({ start }: Span): boolean {
    const last = start > 0 ? this.understood.lastIndexOf(true, start - 1) : -1;
    return last >= 0 && this.lower.slice(last + 1, start).trim() === '';
  }

  isFirst({ start }: Span): boolean {
    return start === 0;
  }

  isLast(span: Span): boolean {
    return /^[\s.,!?)]*$/.test(this.after(span));
  }

  /** Whether this number counts or names something, instead of telling a time or day: "room 5", but not "room at 5". */
  isAmount(span: Span & Partial<Found>): boolean {
    return AMOUNT.test(this.after(span)) || (!span.groups?.lead && LABEL.test(this.before(span)));
  }

  /** Whether a number like this one, 12.50, is money. */
  isMoney(span: Span): boolean {
    return MONEY.test(this.lower) || BILL.test(this.before(span));
  }

  /** Remember what this is, and take it out of the title unless that would lose something. */
  take(span: Span, kind: string, keep = false): void {
    this.matched.push({ text: this.text.slice(span.start, span.end), kind });
    this.understood.fill(true, span.start, span.end);
    if (keep || TELLING.test(this.before(span)) || TELLING_BEHIND.test(this.after(span))) return;
    const lead = LEADS[kind]?.exec(this.before(span))?.[0].length ?? 0;
    this.inTitle.fill(false, span.start - lead, span.end);
  }

  /** Where something understood starts next, or the text ends. */
  private nextUnderstood(from: number): number {
    const next = this.understood.indexOf(true, from);
    return next < 0 ? this.text.length : next;
  }

  /** "@ Mama Trattoria" anywhere, or "at Mama Trattoria" at the end. */
  takePlace(): string | null {
    for (const pattern of [/(?<!\S)@\s*(?=\S)/gu, /(?<!\S)(?:at|bei|in)\s+(?=\p{Lu})/gu]) {
      for (let match = pattern.exec(this.text); match; match = pattern.exec(this.text)) {
        const start = match.index;
        const from = start + match[0].length;
        const end = this.nextUnderstood(from);
        const place = this.text.slice(from, end).split(/[\n,;]/)[0]!.replace(/[\s([–—-]+$/, '');
        const span = { start, end: from + place.length };
        if (place.length < 2 || this.nextUnderstood(start) < from) continue;
        if (match[0][0] !== '@' && this.titleFrom(span.end) !== '') continue;
        this.take(span, 'location');
        return place;
      }
    }
    return null;
  }

  get title(): string {
    return this.titleFrom(0);
  }

  private titleFrom(start: number): string {
    let left = '';
    for (let at = start; at < this.text.length; at++) left += this.inTitle[at] ? this.text[at]! : '\0';
    return left
      .replace(/\0(?:\s*\0)+/g, '\0')
      .replace(/\(\s*\0\s*\)/g, '\0')
      .replace(/\(\s*\0\s*/g, '(')
      .replace(/\s*\0\s*\)/g, ')')
      .replace(/[\s,;:–—-]*\0[\s,;:.!?–—-]*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}

// ---------------------------------------------------------------------------
// Times
// ---------------------------------------------------------------------------

/** A time as it was written. Which half of the day it is in may be left to guess. */
interface Clock {
  hour: number;
  minute: number;
  half: 'am' | 'pm' | null;
  /** Minutes put in words, from the hour that was named. */
  shift: number;
  /** Nothing but a number: "at 5", "friday 3-5". */
  bare: boolean;
  /** 03:30 is at night. 3:30 may not be. */
  exact: boolean;
}

interface Times {
  from: Clock;
  to: Clock | null;
}

function readClock(groups: Found['groups'], n: 1 | 2): Clock | null {
  const [digits, minute, mark] = [groups[`hour${n}`]!, groups[`minute${n}`], groups[`mark${n}`]?.replace(/\./g, '')];
  const hour = Number(digits);
  if (hour > 24 || (hour === 24 && Number(minute ?? 0) > 0)) return null;
  const half = mark === 'am' || mark === 'öö' ? 'am' : mark === 'pm' || mark === 'ös' ? 'pm' : null;
  return {
    hour,
    minute: Number(minute ?? /\d+/.exec(mark ?? '')?.[0] ?? 0),
    half,
    shift: 0,
    bare: !minute && !mark,
    exact: digits.startsWith('0') || hour > 12,
  };
}

/**
 * Times that cannot be anything else: 19:00, 8pm, 15 Uhr, at 9.30.
 *
 * They are looked for before dates, or "9.10 Uhr" would be a day in October.
 */
function readClearTimes(reading: Reading): Times | null {
  for (const found of reading.all(CLOCK_RANGE)) {
    const { lead, joint, between } = found.groups;
    const isBetween = between !== undefined || lead === 'between' || lead === 'zwischen';
    const isSure =
      ((isBetween || /^(?:from|von)$/.test(lead ?? '')) && !MONTH_BEHIND.test(reading.after(found))) ||
      /^(?:um|saat)$/.test(lead ?? '') ||
      [1, 2].some((n) => found.groups[`point${n}`] === ':' || found.groups[`mark${n}`]);
    // "from 3.01 to 10.01" is in January. Nobody plans to the minute.
    const isDates = [1, 2].every((n) => found.groups[`point${n}`] === '.' && /^(?:0[1-46-9]|1[12])$/.test(found.groups[`minute${n}`]!));
    if (isSure && isUntilDate(reading, found)) {
      // The first hour is read below, and the title says until when.
      if (DATE_BEFORE.test(reading.before(found))) continue;
      reading.isUnclear = true;
      return null;
    }
    if (!isSure || isDates || (/^(?:and|und|ve|ile|ila)$/.test(joint!) && !isBetween)) continue;
    const times = readRange(reading, found);
    if (times) return times;
  }

  for (const found of reading.all(CLOCK_TIME)) {
    const { lead, spoken, point1, mark1 } = found.groups;
    const from = readClock(found.groups, 1);
    if (!from || !(point1 === ':' || mark1 || spoken || (point1 === '.' && lead))) continue;
    if (spoken) from.shift = SPOKEN_MINUTES[spoken.replace(/\s+/g, ' ')] ?? 0;
    reading.take(found, 'time', MORE_TIMES.test(reading.after(found)));
    return { from, to: null };
  }
  return null;
}

/** Whether the second number is a day: "2 jan 10am to 5 jan", "02.01. 15:00 - 05.01." */
function isUntilDate(reading: Reading, found: Found): boolean {
  const { point2, minute2, mark2 } = found.groups;
  const behind = reading.after(found);
  if (mark2) return false;
  return point2 ? point2 === '.' && /^(?:0[1-9]|1[0-2])$/.test(minute2!) && /^\.(?!\d)/.test(behind) : MONTH_BEHIND.test(behind);
}

function readRange(reading: Reading, found: Found): Times | null {
  const [from, to] = [readClock(found.groups, 1), readClock(found.groups, 2)];
  if (!from || !to || (to.bare && reading.isAmount(found))) return null;
  // Nobody plans eleven hours without saying so. "2-1" is a score.
  const hours = (to.hour - from.hour + 24) % 12;
  if (from.bare && to.bare && (hours === 0 || hours > 10)) return null;

  // "8-10pm" is in the evening from the start. "11-1pm" is not.
  if (!to.bare) from.bare = false;
  if (!from.half && to.half) {
    if ((from.hour % 12) * 60 + from.minute <= (to.hour % 12) * 60 + to.minute) from.half = to.half;
    else from.exact = true;
  }
  // Whoever writes "6-14" has a clock with 24 hours, and 6 is in the morning.
  if (!from.half && from.hour < to.hour && to.hour > 12 && to.hour < 24) from.exact = true;
  reading.take(found, 'time-range');
  return { from, to };
}

/** Whether 9.30 is a time all by itself: hardly anything else ends in a quarter of an hour. */
const isQuarter = (reading: Reading, found: Found, n: 1 | 2): boolean =>
  found.groups[`point${n}`] === '.' &&
  Number(found.groups[`minute${n}`]) % 15 === 0 &&
  Number(found.groups[`hour${n}`]) > 6 &&
  (reading.isFirst(found) || reading.isLast(found));

/** What only looks like a time next to a date: "friday 10-12", "tomorrow 9.10". */
function readLooseTimes(reading: Reading, hasDay: boolean): Times | null {
  for (const found of reading.all(CLOCK_RANGE)) {
    const isNear = hasDay && (reading.isBeside(found) || reading.isLast(found));
    if (!isNear && !isQuarter(reading, found, 1) && !isQuarter(reading, found, 2)) continue;
    // "friday 2-3 beers"
    const isCount = Number(found.groups.hour2) - Number(found.groups.hour1) === 1 && Number(found.groups.hour1) < 6;
    if (/^(?:and|und|ve|ile)$/.test(found.groups.joint!) || (isCount && !reading.isLast(found))) continue;
    if (reading.isMoney(found) || reading.isAmount(found)) continue;
    const times = readRange(reading, found);
    if (times) return times;
  }

  for (const found of reading.all(CLOCK_TIME)) {
    const from = readClock(found.groups, 1);
    if (!from || found.groups.point1 !== '.' || reading.isAmount(found) || reading.isMoney(found)) continue;
    if (!(hasDay && reading.isBeside(found)) && !isQuarter(reading, found, 1)) continue;
    reading.take(found, 'time');
    return { from, to: null };
  }
  return null;
}

/** "5.1 ab 15 Uhr", "5.1 15.30" and "5.1 öğleden sonra 3". */
const SOME_HOUR_BEHIND = new RegExp(
  `^\\s+(?:(?:(?:ab|nach|vor|bis|after|before|by|until|till)\\s+)?\\d{1,2}(?:[:.]\\d\\d|\\s*(?:uhr|[ap]m)${END})|(?:${anyOf(PARTS)})\\s+\\d)`,
  'u',
);

/** "look at 3 flats" is not a time, "meeting at 3 with Cem" is. */
const standsAlone = (reading: Reading, hour: Span): boolean =>
  reading.isLast(hour) || /^\s*(?:[,;.!?)]|(?:with|on|for|mit|im|am|für|zum)\s)/.test(reading.after(hour));

/** The "um 8" right behind a day, if it is not an amount. */
function hourBehind(reading: Reading, day: Span): Span | null {
  const match = HOUR_BEHIND.exec(reading.after(day));
  if (!match || (match.groups!.lead ?? match.groups!.suffix) === undefined || Number(match.groups!.hour1) > 24) return null;
  const hour = { start: day.end, end: day.end + match[0].length };
  return reading.isAmount(hour) ? null : hour;
}

/** "at 5", "um 8", "saat 5'te", and "akşam 8" with the part of the day right there. */
function readLooseHour(reading: Reading, day: Span | null, part: FoundPart | null): Times | null {
  const saysSo = ({ groups }: Found) => (groups.lead ?? groups.suffix ?? groups.oclock) !== undefined;
  // "table for 2 tonight at 8" has two numbers next to the evening.
  const hours = [...reading.all(LOOSE_HOUR)];
  for (const found of [...hours.filter(saysSo), ...hours.filter((hour) => !saysSo(hour))]) {
    const { lead, hour1, half, suffix, oclock } = found.groups;
    const from = readClock(found.groups, 1);
    if (!from || Number(hour1) < 1 || reading.isAmount(found)) continue;

    const isWritten = /^(?:um|saat|gegen)$/.test(lead ?? '') || oclock !== undefined || /^['’]/.test(suffix ?? '');
    const isByPart = part !== null && reading.areTogether(found, part) && (saysSo(found) || isHourOf(reading, found, part));
    const isByDay = day !== null && reading.areTogether(found, day) && (lead !== undefined || suffix !== undefined);
    const isLed = lead !== undefined && (reading.isFirst(found) || standsAlone(reading, found));
    if (!isWritten && !isByPart && !isByDay && !isLed) continue;

    if (half) from.minute = 30;
    reading.take(found, 'time');
    return { from, to: null };
  }
  return null;
}

interface FoundPart extends Span {
  part: Part;
}

/** Whether a bare number next to a part of the day is its hour: "7 tonight" and "gece 3", but not "dinner for 6 tonight". */
function isHourOf(reading: Reading, found: Found, { part }: FoundPart): boolean {
  const before = reading.before(found);
  if (/(?:^|\s)(?:for|für|fuer|with|mit)\s+$/.test(before)) return false;
  return isSaidWith(part, Number(found.groups.hour1)) || /(?:^|\s)gece\s+$/.test(before) || /^\s+in the\s/.test(reading.after(found));
}

function isSaidWith(part: Part, hour: number): boolean {
  const [from, to] = SAID_WITH[part];
  return hourInPart(hour, part) >= from && hourInPart(hour, part) <= to;
}

/** "Every morning" is no time by itself, but tells seven in the morning from seven in the evening. */
const EVERY = /(?:^|\s)(?:every|each|jeden|jede|her)\s+$/;

/** The part of the day that is meant, if one is. */
function readPart(reading: Reading, day: Span | null): FoundPart | null {
  for (const found of reading.all(PART_WORD)) {
    const word = found.groups.part!;
    const [before, after] = [reading.before(found), reading.after(found)];
    if (EVERY.test(before) || /(?:^|\s)(?:good|guten|gute|iyi)\s+$/.test(before)) continue;
    // "otel 2 gece" is a hotel for two nights.
    if (word === 'gece' && /(?<!\S|saat\s+)\d{1,2}\s+$/.test(before)) continue;

    const isNumber = /(?<!\S)\d{1,2}\s+$/.test(before) || /^\s+(?:(?:um|gegen)\s+)?\d{1,2}(?!\S)/.test(after);
    const isMeant =
      word in CLEAR_PARTS ||
      (word in TURKISH_PARTS && !DESCRIBED.test(after)) ||
      (word in GERMAN_PARTS && (isNumber || reading.isBeside(found))) ||
      (word in OTHER_PARTS && (LEADS.daypart!.test(before) || (day !== null && day.end <= found.start && reading.areTogether(day, found))));
    if (!isMeant) continue;

    reading.take(found, 'daypart');
    return { ...found, part: PARTS[word]! };
  }
  return null;
}

/** The part of the day that the title speaks of: "run every morning at 7", "evening class at 7". */
function partInTitle(reading: Reading, { hour, half, bare, exact }: Clock): Part | null {
  if (half || exact) return null;
  for (const found of reading.all(PART_WORD)) {
    const part = PARTS[found.groups.part!]!;
    // The cleaners have the evening dress ready at ten in the morning.
    if (/^\s+(?:dress|gown|suit|coat|elbise)/.test(reading.after(found))) continue;
    if (EVERY.test(reading.before(found)) || ((bare || hour < 10) && isSaidWith(part, hour))) return part;
  }
  return null;
}

/** "8 in the evening" and "3 in the afternoon", on a clock with 24 hours. After midnight it goes on. */
function hourInPart(hour: number, part: Part): number {
  if (hour > 12 || part === 'morning') return hour;
  if (part === 'noon') return hour < 5 ? hour + 12 : hour;
  if (part === 'afternoon') return hour < 9 ? hour + 12 : hour;
  return hour % 12 < (part === 'evening' ? 4 : 7) ? (hour % 12) + 24 : hour + 12;
}

/** Minutes after midnight. What was not said is guessed from what people do when. */
function minutesOf(time: Clock, part: Part | null, text: string, hasDay: boolean, now: number): number {
  const { hour, minute, half, bare, exact } = time;
  const rest = minute + time.shift;
  if (half && hour <= 12) {
    const isNextDay = half === 'am' && (part === 'evening' || part === 'night');
    return ((hour % 12) + (half === 'pm' ? 12 : isNextDay ? 24 : 0)) * 60 + rest;
  }
  if (part) return hourInPart(hour, part) * 60 + rest;
  if (exact || hour === 0 || hour === 12) return hour * 60 + rest;

  const [early, late] = [hour * 60 + rest, (hour + 12) * 60 + rest];
  if (MORNING_THINGS.test(text) || (!bare && TICKETS.test(text))) return early;
  if (hour <= (bare ? 6 : 5) || (EVENING_THINGS.test(text) && hour < (bare && !PARTY.test(text) ? 12 : 10))) return late;
  // "call Ben at 8", said at nine.
  return bare && !hasDay && early <= now && late > now ? late : early;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** A day, as the midnight a clock on the wall shows. */
interface FoundDay extends Span {
  at: number;
  kind: 'date' | 'relative-day' | 'weekday';
  /** There is more to it than this day, so the title has to go on saying it. */
  more: boolean;
}

const weekdayOf = (at: number): number => new Date(at).getUTCDay();
/** The same with Monday as 0, because that is where a week begins. */
const mondayFirst = (at: number): number => (weekdayOf(at) + 6) % 7;

/** "in two weeks" also says how far that is, and may go with a weekday. */
interface DayWord extends FoundDay {
  counts?: 'days' | 'weeks';
}

/** "tomorrow", "in 3 days", "friday". */
function* dayWords(reading: Reading, today: number): Generator<DayWord> {
  for (const found of reading.all(DAY_WORD)) {
    const { relative, count, count2, days, days2, weekday: name, week, week2, always } = found.groups;
    const before = reading.before(found);
    const more = MORE_DAYS.test(reading.after(found));
    if (SOME_OTHER.test(before) || (name !== undefined && SOME_OTHER_WEEKDAY.test(before))) continue;

    if (relative !== undefined) {
      if (relative === 'morgen' && IN_THE_MORNING.test(before)) continue;
      yield { ...found, at: today + RELATIVE_DAYS[relative]! * DAY, kind: 'relative-day', more };
      continue;
    }
    const many = count ?? count2;
    if (many !== undefined) {
      // "So in zwei Wochen" is on a sunday, or in about two weeks.
      if (/(?:^|\s)so[.,]?\s+$/.test(before)) return;
      const counts = days ?? days2 ? 'days' : 'weeks';
      const ahead = (COUNTS[many] ?? Number(many)) * (counts === 'weeks' ? 7 : 1);
      yield { ...found, at: today + ahead * DAY, kind: 'relative-day', more, counts };
      continue;
    }

    if (always === 's' && name!.length < 5) continue;
    const weekday = ALL_WEEKDAYS[name as keyof typeof ALL_WEEKDAYS]!;
    const coming = (weekday - weekdayOf(today) + 7) % 7;
    const isNext = IS_NEXT.test(before);
    let ahead = coming;
    if ((week ?? week2) || isNext) {
      // The one in the week that begins on the coming Monday. Only that nobody
      // says "next monday" on a Sunday when they mean tomorrow.
      ahead = ((8 - weekdayOf(today)) % 7 || 7) + ((weekday + 6) % 7);
      if (isNext && ahead === 1) ahead += 7;
    } else if (coming === 0 && IS_COMING.test(before)) {
      ahead = 7;
    }
    const at = today + ahead * DAY;
    const numbered = withNumber(reading, found, today + coming * DAY, at);
    if (numbered?.at === null) {
      reading.hasOtherDay = true;
      return;
    }
    if (numbered) {
      yield { ...numbered, at: numbered.at, kind: 'weekday', more: MORE_DAYS.test(reading.after(numbered)) };
      continue;
    }
    // In "next week on sat" the name is not where it begins.
    const start = week === undefined ? found.start : reading.lower.indexOf(name!, found.start + week.length);
    if (name! in SHORT_WEEKDAYS && !isShortDay(reading, { start, end: found.end })) continue;
    const isDescribing = TURKISH_DAYS.test(name!) && !/günü/.test(reading.lower.slice(found.start, found.end)) && DESCRIBED.test(reading.after(found));
    yield { ...found, at, kind: 'weekday', more: more || isDescribing || always !== undefined || DAYS_BEFORE.test(before) };
  }
}

/** A day and its number: "friday 25th", "Do 24. 15 Uhr", "wed 13 7pm". There may be no such day, and then nobody knows which one is meant. */
function withNumber(reading: Reading, day: Span, coming: number, at: number): (Span & { at: number | null }) | null {
  const number = /^,?\s+(?:(?:the|de[rnm])\s+)?(\d{1,2})(st|nd|rd|th|\.)?(?=[\s,]|$)/.exec(reading.after(day));
  const span = number && { start: day.start, end: day.end + number[0].length };
  if (!span || reading.isAmount(span) || !reading.isNew(span)) return null;
  const isBeforeHour = isBeforeTime(reading, span);
  // Written small, "so 3. Runde" and "do 2 loads" are no days.
  if (/^(?:so|do)(?!\p{L})/u.test(reading.text.slice(day.start)) && !isBeforeHour) return null;
  // "friday 25th" and "friday 25 8pm" may be further away. "friday 25" has to be the coming one.
  const same = nextWithNumber(coming, Number(number[1]), 7, number[2] || isBeforeHour ? 62 : (at - coming) / DAY);
  if (same !== null) return { ...span, at: same };
  const isDay = isBeforeHour || (number[2] !== undefined && (reading.isLast(span) || hourBehind(reading, span) !== null));
  return isDay ? { ...span, at: null } : null;
}

/** The day that these words name, if they name one: with other weeks around it, nobody knows which friday it is. */
function findDayWord(reading: Reading, today: number): FoundDay | null {
  const [first, second] = dayWords(reading, today);
  if (!first) return null;
  const day = second && PAIRED.test(reading.lower.slice(first.end, second.start)) ? inItsWeek(first, second, today) : first;
  if (!day || SOME_OTHER_BEHIND.test(reading.after(day))) return null;
  const other = day.counts ? A_WEEKDAY : day.kind === 'weekday' ? OTHER_WEEK : null;
  return other?.test(reading.around(day)) ? null : day;
}

/** "friday in two weeks" and "in two weeks on friday" are one day. */
function inItsWeek(first: DayWord, second: DayWord, today: number): DayWord | null {
  if (!first.counts === !second.counts) return first;
  const [name, count] = first.counts ? [second, first] : [first, second];
  const at = count.counts === 'weeks' ? name.at + count.at - today : count.at;
  if (name.at - today > 6 * DAY || weekdayOf(at) !== weekdayOf(name.at)) return null;
  // "in two weeks on monday" is before or after these two weeks. Only if a monday is still to come in this one, that is the same.
  const later = mondayFirst(name.at) - mondayFirst(today);
  if (name === second && at !== count.at && (later < 0 || later > 3)) return null;
  return { ...name, start: first.start, end: second.end, at, more: second.more };
}

/** Whether a time comes right behind this day: "15:00", "9.10" or "abends". */
function isBeforeTime(reading: Reading, day: Span): boolean {
  const after = reading.after(day);
  const time = /^[\s.,]+\d{1,2}\.\d\d(?!\d)/.exec(after);
  if (reading.isFollowed(day) || (time && !reading.isAmount({ start: day.end, end: day.end + time[0].length }))) return true;
  return PART_BEHIND.test(after);
}

/** "so 10:00", "Fr um 8" and "am Mi" are days. "so she knows" and "sun cream" are not. */
function isShortDay(reading: Reading, found: Span): boolean {
  // "so um 10 Uhr" is around ten, and "can we do 3pm" on no particular day.
  if (A_WORD_AFTER_ALL.test(reading.text.slice(found.start)) || ENGLISH_DO.test(reading.text.slice(0, found.end))) return false;
  if (isBeforeTime(reading, found) || SHORT_DAY_AND_WEEKS.test(reading.lower.slice(found.start))) return true;
  const word = /^\p{L}+/u.exec(reading.lower.slice(found.start))![0];
  const isLed = SHORT_DAY_LEADS.test(reading.before(found));
  const isCapital = /\p{Lu}/u.test(reading.text[found.start]!);
  // "3pm sat" and "um 5 Mo". But "abends so" is no sunday.
  const isBehindHour = HOUR_BEFORE.test(reading.before(found)) && (isCapital || word !== 'so');
  if (reading.isLast(found) && (isBehindHour || reading.isBehind(found))) return true;
  const hour = SHORT_DAY_AND_HOUR.test(reading.lower.slice(found.start)) ? hourBehind(reading, found) : null;
  if (hour) {
    // "so um 8" is around eight, and "we sat at 3 tables" goes on behind the number.
    const isWord = word === 'so' || (/^(?:sat|sun)$/.test(word) && !standsAlone(reading, hour));
    if (isCapital || isLed || !isWord) return true;
  }
  const isEnglish = /^(?:sat|sun)$/.test(word) && !SUN_THINGS.test(reading.after(found));
  return isLed && (reading.isLast(found) || isCapital || isEnglish);
}

/** "24.12.", "3 january", "2026-12-24". */
function findWrittenDate(reading: Reading, today: number, dateOrder: 'dmy' | 'mdy', word: FoundDay | null): FoundDay | null {
  /** The day, or null if there is no such day, or it is long gone. That goes for the days up to `last`, too, once they have begun. */
  const dayOf = (year: string | undefined, month: number, day: number, last = day): number | null => {
    const thisYear = new Date(today).getUTCFullYear();
    const first = year ? Number(year) + (year.length === 2 ? 2000 : 0) : thisYear;
    // Without a year it is the next such day, which on the 29th of February takes a while.
    for (const candidate of year ? [first] : [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => first + n)) {
      const at = Date.UTC(candidate, month - 1, day);
      const isReal = month >= 1 && month <= 12 && day >= 1 && new Date(at).getUTCDate() === day;
      if (isReal && at + (last - day) * DAY >= today && candidate <= thisYear + 10) return at >= today ? at : null;
    }
    return null;
  };
  const isLed = (found: Span) => /(?:^|\s)(?:on|am|den|dem|zum|bis|vom|ab|until|till)\s+$/.test(reading.before(found));
  const weekdayBeside = (found: Span): number | undefined =>
    ALL_WEEKDAYS[(WEEKDAY_BEFORE.exec(reading.before(found)) ?? WEEKDAY_BEHIND.exec(reading.after(found)))?.[1] ?? ''];
  const isOther = () => {
    reading.hasOtherDay = true;
    return null;
  };
  const asDate = (found: Span, at: number, more = false): FoundDay | null => {
    // "Mon 21 Dec", said on the 22nd, was yesterday and is not in a year. With "tuesday 24.12." nobody knows which one is meant.
    if (SOME_OTHER_DATE.test(reading.before(found)) || (weekdayBeside(found) ?? weekdayOf(at)) !== weekdayOf(at)) return isOther();
    const behind = reading.after(found);
    // In "24.12., 9.10" the first has the dot of a day, and the other is ten past nine.
    const isTime = reading.lower[found.end - 1] === '.' && /^,\s*\d{1,2}\.\d\d(?![\d.])/.test(behind);
    if (isTime || !MORE_DAYS.test(behind)) return { ...found, at, kind: 'date', more };
    // "21.12. - 02.01." has begun as well, because the last day comes before the next first one. And that one is no time.
    const joint = AND_THEN.exec(behind)![0].length;
    const last = findWrittenDate(new Reading(behind.slice(joint, joint + 40)), today, dateOrder, null);
    if (last && last.at < at) return isOther();
    return { start: found.start, end: found.end + (last?.start === 0 ? joint + last.end : 0), at, kind: 'date', more: true };
  };

  for (const found of reading.all(ISO_DATE)) {
    const at = dayOf(found.groups.year, Number(found.groups.month), Number(found.groups.day));
    if (at !== null) return asDate(found, at);
  }

  for (const found of reading.all(NUMERIC_DATE)) {
    const { first, a, mark, b, year, dot } = found.groups;
    // With dots the day is always first. With slashes the numbers may tell.
    const isDayFirst = mark === '.' || Number(a) > 12 || (Number(b) <= 12 && dateOrder === 'dmy');
    const [day, month] = isDayFirst ? [a!, b!] : [b!, a!];
    const at = dayOf(year, Number(month), Number(first ?? day), Number(day));
    if (at === null || Number(first) > Number(a) || AMOUNT.test(reading.after(found))) continue;

    if (!year && !dot) {
      if (first !== undefined || LABEL.test(reading.before(found)) || a + mark! + b === '24/7' || a + mark! + b === '9/11') continue;
      // "tomorrow 9.10" is ten past nine, unless tomorrow is the 9th of October.
      if (word && word.at !== at && weekdayOf(word.at) !== weekdayOf(at) && reading.areTogether(found, word)) continue;
      if (word && word.kind === 'relative-day' && word.at !== at && reading.areTogether(found, word)) continue;
      // "1.5" and "1/2" are more often amounts.
      const isAmountLike = mark === '.' ? b!.length === 1 || reading.isMoney(found) : Number(a) < Number(b) && Number(b) <= 10;
      const isBeside =
        reading.isBeside(found) || hourBehind(reading, found) !== null || (word !== null && reading.areTogether(found, word));
      if (isAmountLike && !isBeside && !isLed(found)) {
        // "5.1 Zahnarzt 15 Uhr" is on that day, or about 5.1 of something, but not about today.
        if (reading.isFirst(found) || reading.isLast(found) || SOME_HOUR_BEHIND.test(reading.after(found))) reading.hasOtherDay = true;
        continue;
      }
    }
    return asDate(found, at, first !== undefined);
  }

  for (const found of reading.all(DAY_AND_MONTH)) {
    const { first, day, month, year } = found.groups;
    const at = dayOf(year, MONTHS[month!]!, Number(first ?? day), Number(day));
    // "28 to 2 january" begins in another month, "at 5 may I call" is no day in May, and "dec 28-jan 3" none in January.
    if (at === null || Number(first) > Number(day) || NO_DAY_BEHIND.test(reading.before(found))) continue;
    return asDate(found, at, first !== undefined);
  }

  for (const found of reading.all(MONTH_AND_DAY)) {
    const { month, day, last, year } = found.groups;
    const at = dayOf(year, MONTHS[month!]!, Number(day), Math.max(Number(day), Number(last ?? 0)));
    const after = reading.after(found);
    if (at === null || AMOUNT.test(after)) continue;
    // In "send Jan 3 photos" Jan is a person, and there are three of something.
    const isClear = !/^(?:jan|april|may|june|august)$/.test(month!) && !/^\s+\p{L}+s(?!\p{L})/u.test(after);
    const isWithDay = year !== undefined || weekdayBeside(found) === weekdayOf(at) || MORE_DAYS.test(after);
    const isWithTime =
      isBeforeTime(reading, found) ||
      hourBehind(reading, found) !== null ||
      /^\s+(?:in the|at (?:noon|midday|night|midnight))(?!\p{L})/u.test(after);
    const isInPlace = reading.isFirst(found) || reading.isLast(found) || reading.isBeside(found) || isLed(found);
    if (isClear || isWithDay || isWithTime || isInPlace) return asDate(found, at, last !== undefined);
  }

  for (const found of reading.all(DAY_OF_MONTH)) {
    const at = nextWithNumber(today, Number(found.groups.day ?? found.groups.day2 ?? found.groups.day3));
    // "on the 3rd floor"
    if (at !== null && (isBeforeTime(reading, found) || hourBehind(reading, found) || reading.isLast(found))) return asDate(found, at);
  }
  return null;
}

/** The first day from `at` on, in steps of so many days, that has this number in its month. */
function nextWithNumber(at: number, number: number, step = 1, most = 62): number | null {
  for (let ahead = 0; ahead <= most; ahead += step) {
    if (new Date(at + ahead * DAY).getUTCDate() === number) return at + ahead * DAY;
  }
  return null;
}

function readDay(reading: Reading, today: number, dateOrder: 'dmy' | 'mdy'): FoundDay | null {
  const word = findDayWord(reading, today);
  const isDated = word?.kind === 'weekday' && (DATE_BEHIND.test(reading.after(word)) || DATE_BEFORE.test(reading.before(word)));
  const day = findWrittenDate(reading, today, dateOrder, word) ?? (isDated ? null : word);
  if (!day) return null;
  reading.take(day, day.kind, day.more);

  // "friday 25.12." says it twice.
  if (day !== word) {
    for (const found of reading.all(DAY_WORD)) {
      const weekday = ALL_WEEKDAYS[found.groups.weekday as keyof typeof ALL_WEEKDAYS];
      const isSame = weekday === undefined ? word?.start === found.start && word.at === day.at : weekday === weekdayOf(day.at);
      if (!isSame || !reading.areTogether(found, day)) continue;
      reading.take(found, 'weekday', day.more);
      return { ...day, start: Math.min(day.start, found.start), end: Math.max(day.end, found.end) };
    }
  }
  return day;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function readDuration(reading: Reading): number | null {
  for (const found of reading.all(DURATION)) {
    const { count, hours, rest } = found.groups;
    const value = Number(count!.replace(',', '.'));
    const minutes = Math.round(hours ? value * 60 + Number(rest ?? 0) : value);
    if (minutes <= 0 || minutes > 14 * 24 * 60 || /(?:^|\s)(?:in|every|alle|her)\s+$/.test(reading.before(found))) continue;
    reading.take(found, 'duration');
    return minutes;
  }
  return null;
}

/** Whether the text names a day that was not understood. "Christmas dinner tonight" is today all the same. */
function namesOtherDay({ text, lower, hasOtherDay }: Reading): boolean {
  return hasOtherDay || ((OTHER_DAY.test(lower) || LONELY_SHORT_DAY.test(text)) && !SAYS_TODAY.test(lower));
}

export function parseQuickAdd(input: string, options: QuickAddOptions = {}): EventDraft {
  const text = input.trim();
  const offset = options.utcOffsetMinutes ?? 0;
  const clockNow = wallClock(options.now ?? Date.now(), offset).getTime();
  const today = Math.floor(clockNow / DAY) * DAY;
  const minuteNow = (clockNow - today) / MINUTE;

  const reading = new Reading(text);
  let times = readClearTimes(reading);
  const day = readDay(reading, today, options.dateOrder ?? 'dmy');
  const part = readPart(reading, day);
  times ??= readLooseTimes(reading, day !== null || part !== null) ?? readLooseHour(reading, day, part);

  // A time without a day is the next such time. "Dentist yesterday 3pm" is not.
  if (reading.isUnclear || (!day && ((!times && !part) || namesOtherDay(reading)))) {
    return { title: text, startsAt: null, endsAt: null, allDay: false, location: null, confidence: 'none', matched: [] };
  }

  const draft = (at: number, startsAt: number, endsAt: number, allDay: boolean): EventDraft => {
    const location = reading.takePlace();
    return {
      title: reading.title || text,
      startsAt: fromWallClock(at + startsAt * MINUTE, offset),
      endsAt: fromWallClock(at + endsAt * MINUTE, offset),
      allDay,
      location,
      confidence: day ? 'high' : 'low',
      matched: reading.matched,
    };
  };
  if (day && !times && !part) return draft(day.at, 0, 24 * 60, true);

  // What has just begun is still meant for today.
  const recently = minuteNow - 5;
  const isToday = !day || day.at === today;
  let start: number;
  if (times) {
    // "today at 8", said at four, is tonight. "Between 8 and 12" is not, whenever it is said.
    const isLong = times.to !== null && (times.to.hour - times.from.hour + 24) % 12 > 3;
    const isGiven = isLong || (day !== null && (!isToday || day.kind === 'weekday'));
    start = minutesOf(times.from, part?.part ?? partInTitle(reading, times.from), reading.lower, isGiven, recently);
  } else {
    const [from, until] = PART_HOURS[part!.part];
    start = from * 60;
    // "this evening", said in the evening.
    if (isToday && start < recently && minuteNow < until * 60) start = Math.ceil(minuteNow / 60) * 60;
  }

  let at = day?.at ?? today;
  if (isToday && start >= 24 * 60 && start - 24 * 60 > minuteNow) at -= DAY;
  else if (start < recently && !day) at += DAY;
  else if (start < recently && day?.kind === 'weekday' && isToday) at += 7 * DAY;

  if (!times?.to) {
    const duration = readDuration(reading);
    return draft(at, start, start + (duration ?? options.defaultDurationMinutes ?? 60), false);
  }
  const { hour, minute, half } = times.to;
  let end = (half && hour <= 12 ? (hour % 12) + (half === 'pm' ? 12 : 0) : hour) * 60 + minute;
  // "22:00-01:00" crosses midnight. "9 to 5" does not.
  while (end <= start) end += half || times.from.hour > 12 ? 24 * 60 : 12 * 60;
  return draft(at, start, end, false);
}
