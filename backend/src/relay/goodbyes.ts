/**
 * Goodbyes in the three languages: where one begins in what the voice is to
 * say, and whether somebody only returns it or still wants something.
 */

/** A full stop after one of these does not end a sentence. */
const SHORTENED = /(?:^|[\s(„“"])(?:dr|prof|hr|fr|st|nr|mr|mrs|ms|sn|av|doç|uzm|op|\p{L}|\d+)$/iu;
/** The same, where nothing has come after it yet: "um 10." may be complete, "Dr." is not. */
const TITLE = /(?:^|[\s(„“"])(?:dr|prof|hr|fr|st|nr|mr|mrs|ms|sn|av|doç|uzm|op)\.$/iu;
const SENTENCE_END = /[.!?…]+[“”"»]*(?=\s|$)/g;
/** Said on parting, whatever comes after it. */
const FAREWELL =
  /wiederhör|wiederseh|tschüs|schöne[nrs]? |angenehmen tag|alles gute|goodbye|\bbye\b|(nice|good|great|lovely|wonderful) (day|evening|weekend)|take care|[iİ]yi (günler|akşamlar|çalışmalar|haftalar|geceler)|kolay gelsin|hoşça|görüşmek/i;

/** Where the sentence ends that `words` begin with, or go on with. -1: not in here. */
export function sentenceEnd(words: string): number {
  for (const end of words.matchAll(SENTENCE_END)) {
    if (!SHORTENED.test(words.slice(0, end.index))) return end.index + end[0].length;
  }
  return -1;
}

/** The same words up to the end of their last sentence: what breaks off after it is left out. */
export function wholeSentences(words: string): string {
  let end = 0;
  for (let next = sentenceEnd(words); next !== -1; next = sentenceEnd(words.slice(end))) end += next;
  return words.slice(0, end).trim();
}

/** Whether what has been said so far breaks off in the middle of a sentence. */
function isUnfinished(said: string): boolean {
  return said !== '' && (!/[.!?…][“”"»]*$/.test(said) || TITLE.test(said));
}

/**
 * Where the goodbye begins in `words`: at the last sentence, or at a farewell
 * before it. `said` is what comes right before them: a sentence that has begun
 * there is finished first.
 */
export function goodbyeAt(words: string, said = ''): number {
  let from = 0;
  if (isUnfinished(said.trim())) {
    const end = sentenceEnd(words);
    from = end === -1 ? words.length : end;
  }
  const rest = words.slice(from);
  const starts = [0];
  for (const end of rest.matchAll(/[.!?…]+[“”"»]*\s+(?=\S)/g)) {
    if (!SHORTENED.test(rest.slice(0, end.index))) starts.push(end.index + end[0].length);
  }
  let at = starts.pop()!;
  while (starts.length > 0 && FAREWELL.test(rest.slice(starts.at(-1), at))) at = starts.pop()!;
  return from + at;
}

/** Small letters without their dots and hooks, whatever the language: "İyi günler" → "iyi gunler". */
function plain(words: string): string {
  return words
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

const wordsOf = (words: string): string[] => plain(words).match(/\p{L}+/gu) ?? [];

/** What people say who want nothing more. A sentence of these words alone is a farewell. */
const PARTING_WORDS = new Set(
  wordsOf(`
    auf wiederhören wiedersehen wiederschauen tschüss tschö tschau ciao servus ade adieu
    danke dankeschön vielen herzlichen besten dank ihnen auch ebenfalls ebenso gleichfalls
    gern gerne geschehen bitte bitteschön keine ursache nichts zu danken gute besserung
    ja gut okay ok alles klar in ordnung prima super wunderbar perfekt genau
    einen eine ein noch schönen schönes schöne guten gute angenehmen erfolgreichen
    tag abend nacht vormittag nachmittag woche wochenende feierabend feiertage und dann also

    iyi günler akşamlar geceler çalışmalar haftalar hafta sonları hayırlı işler
    görüşürüz görüşmek üzere hoşça kalın hoşçakalın kendinize bakın güle
    teşekkür teşekkürler ederim ederiz çok sağ olun sağolun rica estağfurullah
    tamam tamamdır peki olur oldu evet tabii size sizlere de da ben biz kolay gelsin geçmiş olsun

    goodbye bye now thank thanks you very much so welcome re have a an nice good great lovely wonderful
    day evening night weekend one afternoon too the same to and yes yeah okay alright all right sure perfect fine
    take care cheers pleasure my not at no problem
  `),
);

/** "Bis Dienstag" is one; "Dienstag" alone may be a correction. */
const UNTIL_THEN = new RegExp(
  String.raw`\b(bis (zum )?(dann|bald|spater|nachher|morgen|ubermorgen|demnachst|nachstes mal|nachsten mal|nachste woche|((nachsten|kommenden) )?(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag))` +
    String.raw`|see you (then|soon|later|tomorrow|next week|(on )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday))` +
    String.raw`|yarin gorusuruz)\b`,
  'g',
);
/** More is to come after one of these. */
const GOES_ON = /\b(und|also|dann|ein|eine|einen|and|so|a|the|ve)( noch)?[\s,.…-]*$/;

/**
 * Whether somebody says goodbye, or yes and thanks, and nothing else. In case
 * of doubt it is something else: a sentence too much does no harm, but a
 * correction nobody hears is an appointment that does not exist.
 */
export function isFarewell(words: string): boolean {
  if (words.includes('?')) return false;
  const said = plain(words).replace(UNTIL_THEN, ' danke ').trim();
  if (GOES_ON.test(said)) return false;
  const each = said.match(/\p{L}+|\d+/gu) ?? [];
  // "İyi günler efendim" is one. "Efendim" alone is somebody who has not understood.
  const polite = each.length > 1 ? each.filter((word) => word !== 'efendim') : each;
  return each.length <= 14 && polite.every((word) => PARTING_WORDS.has(word));
}
