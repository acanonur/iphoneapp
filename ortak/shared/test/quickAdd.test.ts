/**
 * What the box on Today makes of the things people type into it.
 *
 * A text it does not understand becomes a to-do and keeps every word, so the
 * worst it can do is to see a date where there is none.
 */

import { describe, expect, it } from 'vitest';
import { parseQuickAdd, type QuickAddOptions } from '../src/datetime.js';

/** Tuesday 22 December 2026 in Berlin, at this time of day. */
const at = (hour: number, minute = 0) => Date.UTC(2026, 11, 22, hour - 1, minute);

/** "title | Fri 25 Dec 20:00-21:00 | place", or "to-do" for a text that is left alone. */
function read(text: string, options: QuickAddOptions = {}): string {
  const plan = parseQuickAdd(text, { now: at(9), utcOffsetMinutes: 60, ...options });
  if (plan.startsAt === null) {
    expect(plan).toMatchObject({ title: text, location: null, matched: [] });
    return 'to-do';
  }
  const [starts, ends] = [plan.startsAt, plan.endsAt!].map((moment) => new Date(moment + 3600_000).toUTCString());
  const year = starts!.slice(12, 16);
  const day = starts!.slice(0, 11).replace(',', '') + (year === '2026' ? '' : ` ${year}`);
  const when = plan.allDay ? day : `${day} ${starts!.slice(17, 22)}-${ends!.slice(17, 22)}`;
  return [plan.title, when, plan.location].filter((part) => part !== null).join(' | ');
}

function check(table: Record<string, string>, options?: QuickAddOptions): void {
  const got = Object.fromEntries(Object.keys(table).map((text) => [text, read(text, options)]));
  expect(got).toEqual(table);
}

describe('what stays a to-do, with every word', () => {
  const lists: Record<string, string[]> = {
    amounts: [
      'buy 2 milk', '10 eggs', 'buy 1.5 l milk', '1/2 kg mince', '2.5 kg potatoes', 'buy 10-12 eggs', '1-2 lemons', '4 to 6 eggs',
      'pick up 3.5 m cable', 'add 1/2 onion', 'bake 1/3 of the dough', 'send 1/2 of the money', '15.000 Schritte', 'do 20 pushups',
      'do 10-12 pushups', 'do 12.5 km run', '30 min run', 'clean the oven 45 min', '2 saat ders çalış', 'bring 7 plates', '7 Tage Regen',
      'call Jan 3 times', 'send Jan 3 photos', 'look at 3 flats', 'um 8 Euro billiger', 'so 10 Leute eingeladen',
    ],
    money: [
      'pay Cem 12.50', 'pay 12.50 €', 'pay 12.10 to Ben', 'kira 12.10', 'kira 15.000 TL', 'lamp 19.99', 'parking ticket 12.30',
      'electricity bill 14.45', 'Rechnung 12.30', 'Stromrechnung 12.10', 'elektrik faturası 12.30',
    ],
    names: [
      'room 12.05', 'read chapter 3-5', 'order size 38/40 shoes', 'size 42.10', 'update to iOS 27.3', 'version 2.10 release', '1.2.3',
      'iPhone 18 case', 'vitamin b12', 'A 5 Hefte', '7up', 'E 5 tanken', 'call 0176 1234567', 'mail a@b.de', 'bus 7 am hauptbahnhof',
      '24/7 support call', '9/11 docu', 'win 2-1', '5te Klasse Heft', 'work on the 3rd chapter', 'meeting with April', 'gift for May',
    ],
    'names with a day in them': [
      'Paket abholen Straße des 17. Juni 135', 'Str. des 17. Juni 135', 'Platz des 18. März', '19 mayıs mahallesi kargo',
      '29 Ekim Cad. No 5', '15 temmuz şehitler köprüsü', 'cancel monday.com subscription', 'www.friday.de', 'mail to friday@example.com',
      'read https://example.com/friday-24.12.', 'watch Freaky Friday', 'black friday deals 9am', 'easter monday 11am walk',
      'Frau Freitag anrufen', 'kara cuma indirimleri',
    ],
    'words that are also days': [
      'buy sun cream', 'buy sat nav', 'arabayı sat', 'araba sat', 'projeyi sun', 'call mum so she knows', 'so schnell', 'I am so happy',
      'So much to do', 'Do not forget milk', 'coffee per person', 'pay per month', 'per Mail', 'Mi Schwimmen', 'annemi ara',
      "friday's party gift", "prepare tomorrow's lunch", "cuma'yı iptal et", 'get a Monday newspaper', 'photos from last friday',
      'Fotos von gestern hochladen',
    ],
    'parts of the day': [
      'morning run', 'buy morning coffee', 'evening dress to the cleaners', 'night light for the hall', 'buy night cream', 'gece kremi al',
      'öğle yemeği', 'akşam yemeği yap', 'sabah koşusu', 'Mittag kochen', 'zu Abend essen', 'früh aufstehen', 'guten Morgen',
      'jeden Morgen Tabletten', 'water plants every morning',
    ],
    'days gone by': [
      'Fotos 20.08.2019 sortieren', 'Oma 2.10.45', 'renew passport 2025', 'yesterday', 'dentist yesterday 3pm', 'Zahnarzt gestern 15 Uhr',
      'dün 15:00 dişçi', 'dün akşam yemek', 'dinner last night 8pm', 'call last monday 10am', 'letzten Freitag 20 Uhr Essen',
      'geçen cuma 20:00 yemek', 'two days ago 3pm', 'vor 2 Tagen um 15 Uhr', 'iki gün önce 15:00', 'concert 20.12.2026 20:00',
      'photo 2019-12-24 18:30', 'dentist 15-Dec-2026 3pm', 'concert december 20, 2026 8pm', 'dentist monday 21/12/2026 3pm',
      'Ihr Termin: Montag, 14.12.2026, 9 Uhr', 'Randevunuz: 14.12.2026 Pazartesi 09:00', 'Mon 21 Dec dentist 3pm', 'Monday December 21 dentist 3pm',
      'fridge broken since friday', 'krank seit Montag 8 Uhr', 'no internet since 3pm', 'geschlossen seit 1.12.',
      'Quittung von letztem Freitag', 'vorigen Montag Zahnarzt',
    ],
    'days that have begun': [
      'Ben away 20-27 december', 'Ben away from dec 20 to jan 3', 'Urlaub 20.12. - 03.01.', 'Schulferien 21.12.2026 - 02.01.2027',
      'okul tatili 20 aralık - 3 ocak', 'closed the 20th to the 27th', 'course dec 21 - 3 jan', 'Weihnachtsmarkt 1.12 - 23.12 ab 17 Uhr',
    ],
    'days counted from another one': [
      '3 days before 24.12. buy gifts', 'two weeks after 3 january', 'the day before friday', 'eine Woche vor Freitag', '3 Tage nach dem 4.1.',
    ],
    'weekdays with a date that is another day': [
      'Dienstag 24.12. Zahnarzt', 'tuesday the 24th dentist 3pm', 'friday november 6 dentist', 'salı 24 aralık diş', 'Montag 31.2. Zahnarzt',
      'friday the 13th party', 'watch Friday the 13th', 'Freitag, der 13. Filmabend',
    ],
    'days it does not look up, with a time': [
      'dentist next week at 10', 'nächste Woche 10 Uhr Zahnarzt', 'haftaya saat 10 diş', 'football this weekend 10am',
      'am Wochenende um 10 Fußball', 'hafta sonu 10:00 maç', 'christmas eve 6pm church', "new year's eve 8pm party", 'easter lunch 1pm',
      'Heiligabend 18 Uhr Kirche', 'Silvesterparty 20 Uhr', 'Rosenmontag 14 Uhr Umzug', 'yılbaşı 20:00 parti', 'dentist in 3 months 10am',
      'Zahnarzt im Januar 10 Uhr', 'dentist 31 april 10am', 'dentist 24th 3pm', 'am 5. Zahnarzt 9 Uhr', "24'ünde 10:00 diş",
      "friday's meeting 10am", 'cumaya 15:00 dişçi', 'every weekday 7am run',
    ],
    'months that may be a person or a verb, with a time': [
      'dentist Jan 15 with Mia 3pm', 'flight May 5 to Berlin 7am', 'send Jan 3 photos at 5pm', 'send march 3 reports 5pm',
      'meet at 5 may be late', 'um 5 Mai anrufen',
    ],
    'days that go with some other week': [
      'dentist friday week', 'dentist a week on friday 9am', 'dentist two weeks from friday', 'dentist two weeks from today 10am',
      'dentist the friday after next', 'dentist the first friday in january', 'dentist friday 10am next week', 'the following friday 8pm',
      'call Ben friday in a week or two', 'dentist friday in a month', 'Zahnarzt übernächsten Freitag', 'Zahnarzt Freitag übernächste Woche',
      'Zahnarzt eine Woche nach Freitag', 'nächste Woche Zahnarzt Freitag 10 Uhr', 'jeden ersten Montag 18 Uhr', 'öbür cuma diş',
      'haftaya bugün diş', 'cumadan iki hafta sonra diş', 'geçen hafta cuma 10:00',
      // The one before those weeks, or the one after them.
      'dentist in two weeks on monday', 'Kontrolle in 4 Wochen am Montag', 'So in zwei Wochen Brunch',
    ],
    'short days with something else than a time behind them': [
      'Do Elternabend 19 Uhr', 'Mi Schwimmen 17 Uhr', 'mi schwimmen 17 uhr', 'Sat dinner 8pm', 'Fr so um 8 Kino', 'Oma so um 15',
      'Mo., Mi., Fr. Training 18:00', 'Mo/Mi/Fr Training 18:00',
    ],
    'too vague': [
      'weekend trip', 'next week dentist', 'christmas', 'in march', 'renew passport before march', 'water plants every day', 'lunch 12-13',
      'kahve 3te', 'be home by 6', "saat 5'e kadar bitir", '2 saat sonra çay', 'ring the bell at Trattoria',
    ],
  };
  for (const [name, texts] of Object.entries(lists)) {
    it(name, () => {
      check(Object.fromEntries(texts.map((text) => [text, 'to-do'])));
    });
  }
});

describe('times', () => {
  it('reads them however they are written', () => {
    check({
      'annemi ara 15:00': 'annemi ara | Tue 22 Dec 15:00-16:00',
      'Zahnarzt um 15 Uhr': 'Zahnarzt | Tue 22 Dec 15:00-16:00',
      'Arzt 9.30 Uhr': 'Arzt | Tue 22 Dec 09:30-10:30',
      'um 9 Uhr 30 Arzt': 'Arzt | Tue 22 Dec 09:30-10:30',
      'Zahnarzt 9.30': 'Zahnarzt | Tue 22 Dec 09:30-10:30',
      'Zahnarzt um 9.30.': 'Zahnarzt | Tue 22 Dec 09:30-10:30',
      'maç 21.45': 'maç | Tue 22 Dec 21:45-22:45',
      'Sport 19:00 h': 'Sport | Tue 22 Dec 19:00-20:00',
      'pick up 3 pizzas 7pm': 'pick up 3 pizzas | Tue 22 Dec 19:00-20:00',
      'flight TK1234 6:45': 'flight TK1234 | Wed 23 Dec 06:45-07:45',
      'halb 9 Uhr Kita': 'Kita | Wed 23 Dec 08:30-09:30',
      'halb 3 Zahnarzt': 'Zahnarzt | Tue 22 Dec 14:30-15:30',
      'viertel vor 1 Essen': 'Essen | Tue 22 Dec 12:45-13:45',
      'quarter to 9am standup': 'standup | Wed 23 Dec 08:45-09:45',
      'half past 5 tea': 'tea | Tue 22 Dec 17:30-18:30',
      'saat 3 buçukta diş': 'diş | Tue 22 Dec 15:30-16:30',
      'saat 10 gibi ara': 'ara | Tue 22 Dec 10:00-11:00',
      'meet Ben around 5pm': 'meet Ben | Tue 22 Dec 17:00-18:00',
      '2 pm': '2 pm | Tue 22 Dec 14:00-15:00',
    });
  });

  it('means the next such time where the text names no other day', () => {
    check({
      'christmas party tonight at 8': 'christmas party | Tue 22 Dec 20:00-21:00',
      'christmas shopping 10am': 'christmas shopping | Tue 22 Dec 10:00-11:00',
      'friday christmas dinner 6pm': 'christmas dinner | Fri 25 Dec 18:00-19:00',
      'last train 23:45': 'last train | Tue 22 Dec 23:45-00:45',
      'nächster Bus 10:15': 'nächster Bus | Tue 22 Dec 10:15-11:15',
      "prepare tomorrow's lunch 3pm": "prepare tomorrow's lunch | Tue 22 Dec 15:00-16:00",
      "Mia's 3rd birthday 3pm": "Mia's 3rd birthday | Tue 22 Dec 15:00-16:00",
      'meet on the 2nd floor 9am': 'meet on the 2nd floor | Tue 22 Dec 09:00-10:00',
      'every day 8am pills': 'every day pills | Wed 23 Dec 08:00-09:00',
      'Wochenendeinkauf 10 Uhr': 'Wochenendeinkauf | Tue 22 Dec 10:00-11:00',
      'Dünger kaufen 10 Uhr': 'Dünger kaufen | Tue 22 Dec 10:00-11:00',
      'Fr. Deniz um 10': 'Fr. Deniz | Tue 22 Dec 10:00-11:00',
      'Do homework 18:00': 'Do homework | Tue 22 Dec 18:00-19:00',
      'doğum günü 15:00': 'doğum günü | Tue 22 Dec 15:00-16:00',
    });
  });

  it('takes an hour with a small word for a time', () => {
    check({
      'meeting at 5 with Cem': 'meeting with Cem | Tue 22 Dec 17:00-18:00',
      'saat 5te diş': 'diş | Tue 22 Dec 17:00-18:00',
      "5'te toplantı": 'toplantı | Tue 22 Dec 17:00-18:00',
      "5 o'clock tea": 'tea | Tue 22 Dec 17:00-18:00',
      'friday at 5 dentist': 'dentist | Fri 25 Dec 17:00-18:00',
      'yarın 3te kahve': 'kahve | Wed 23 Dec 15:00-16:00',
      'call 5 people at 6': 'call 5 people | Tue 22 Dec 18:00-19:00',
    });
  });

  it('guesses the half of the day from what is planned', () => {
    check({
      'dinner at 8': 'dinner | Tue 22 Dec 20:00-21:00',
      'dinner 8:30': 'dinner | Tue 22 Dec 20:30-21:30',
      'movie at 10': 'movie | Tue 22 Dec 22:00-23:00',
      'birthday party at 11': 'birthday party | Tue 22 Dec 11:00-12:00',
      'breakfast at 8': 'breakfast | Wed 23 Dec 08:00-09:00',
      'friday at 9 dentist': 'dentist | Fri 25 Dec 09:00-10:00',
      'dentist 3:30': 'dentist | Tue 22 Dec 15:30-16:30',
      'dentist 03:30': 'dentist | Wed 23 Dec 03:30-04:30',
      'flight 5:40': 'flight | Wed 23 Dec 05:40-06:40',
      'operation 8:30': 'operation | Wed 23 Dec 08:30-09:30',
      'ice cream 5:00': 'ice cream | Tue 22 Dec 17:00-18:00',
    });
    check(
      {
        'call at 9': 'call | Tue 22 Dec 21:00-22:00',
        'at 8 Mia': 'Mia | Wed 23 Dec 08:00-09:00',
        'gym 8:00': 'gym | Wed 23 Dec 08:00-09:00',
      },
      { now: at(20, 30) },
    );
  });

  it('reads from when until when', () => {
    check({
      'lunch 12:00-13:00': 'lunch | Tue 22 Dec 12:00-13:00',
      '8-10pm party': 'party | Tue 22 Dec 20:00-22:00',
      '11-1pm lunch': 'lunch | Tue 22 Dec 11:00-13:00',
      '10pm-2am party': 'party | Tue 22 Dec 22:00-02:00',
      'Dienst 19:00-7:00': 'Dienst | Tue 22 Dec 19:00-07:00',
      '8-10 Uhr Handwerker': 'Handwerker | Wed 23 Dec 08:00-10:00',
      'von 9 bis 17 Uhr Kurs': 'Kurs | Tue 22 Dec 09:00-17:00',
      'work from 9 to 5': 'work | Tue 22 Dec 09:00-17:00',
      'between 2 and 4 plumber': 'plumber | Tue 22 Dec 14:00-16:00',
      '14:00 ile 16:00 arası usta': 'usta | Tue 22 Dec 14:00-16:00',
      '14.30-15.30 call': 'call | Tue 22 Dec 14:30-15:30',
      'yoga 18:00 1 h 30 min': 'yoga | Tue 22 Dec 18:00-19:30',
      'yoga 18:00 30 min early': 'yoga 30 min early | Tue 22 Dec 18:00-19:00',
    });
  });

  it('knows an early shift from a late one', () => {
    check({
      'shift friday 6-14': 'shift | Fri 25 Dec 06:00-14:00',
      'shift friday 5:30-13:30': 'shift | Fri 25 Dec 05:30-13:30',
      'shift friday 14-22': 'shift | Fri 25 Dec 14:00-22:00',
      'shift friday 9-5': 'shift | Fri 25 Dec 09:00-17:00',
    });
  });

  it('means tonight by "today at 8" later in the day, but the next morning by "8 to 12"', () => {
    check(
      {
        'call Ben today at 8': 'call Ben | Tue 22 Dec 20:00-21:00',
        'heute um halb 8 Zahnarzt': 'Zahnarzt | Tue 22 Dec 19:30-20:30',
        'call Ben today 8am': 'call Ben | Tue 22 Dec 08:00-09:00',
        'call Ben tomorrow at 8': 'call Ben | Wed 23 Dec 08:00-09:00',
        'plumber between 8 and 12': 'plumber | Wed 23 Dec 08:00-12:00',
        'plumber today between 8 and 12': 'plumber | Tue 22 Dec 08:00-12:00',
      },
      { now: at(16) },
    );
  });

  it('leaves in the title until which day something goes on', () => {
    check({
      'Hotel 02.01. 15:00 - 05.01. 11:00': 'Hotel 15:00 - 05.01. 11:00 | Sat 02 Jan 2027 15:00-16:00',
      'car hire 2 jan 10am to 5 jan 10am': 'car hire to 5 jan 10am | Sat 02 Jan 2027 10:00-11:00',
      'trip fri 6pm to 3 jan': 'to-do',
    });
  });

  it('knows "room 5" from "room at 5"', () => {
    check({
      'room 5 tomorrow': 'room 5 | Wed 23 Dec',
      'book room at 5 tomorrow': 'book room | Wed 23 Dec 17:00-18:00',
      'clean house from 5 to 7 tomorrow': 'clean house | Wed 23 Dec 17:00-19:00',
      'Bus 8 morgen': 'Bus 8 | Wed 23 Dec',
      'Bus um 8 morgen': 'Bus | Wed 23 Dec 08:00-09:00',
      'line 4 at 5 tomorrow': 'line 4 | Wed 23 Dec 17:00-18:00',
    });
  });

  it('does not take the German "am" for a morning', () => {
    check({
      'Treffen um 19:30 am Bahnhof': 'Treffen am Bahnhof | Tue 22 Dec 19:30-20:30',
      'Treffen um 3 am Samstag': 'Treffen | Sat 26 Dec 15:00-16:00',
      'Termin 7 am 24.12.': 'Termin 7 | Thu 24 Dec',
      'gym 7 am': 'gym | Wed 23 Dec 07:00-08:00',
    });
  });
});

describe('days', () => {
  it('reads them by name', () => {
    check({
      'call mum sunday': 'call mum | Sun 27 Dec',
      'Freitag Oma': 'Oma | Fri 25 Dec',
      'cuma günü saat 20:00 yemek': 'yemek | Fri 25 Dec 20:00-21:00',
      'next friday dinner': 'dinner | Fri 01 Jan 2027',
      'coming friday dinner': 'dinner | Fri 25 Dec',
      'kommenden Freitag Oma': 'Oma | Fri 25 Dec',
      'önümüzdeki cuma yemek': 'yemek | Fri 25 Dec',
      'friday next week lunch': 'lunch | Fri 01 Jan 2027',
      'haftaya salı diş': 'diş | Tue 29 Dec',
      'morgen Müll rausbringen': 'Müll rausbringen | Wed 23 Dec',
      'in 3 days call': 'call | Fri 25 Dec',
      'in einer Woche Müll': 'Müll | Tue 29 Dec',
      '2 hafta sonra kontrol': 'kontrol | Tue 05 Jan 2027',
      friday: 'friday | Fri 25 Dec',
    });
  });

  it('takes "next" for the week that begins on the coming Monday', () => {
    check({
      'next monday dentist': 'dentist | Mon 28 Dec',
      'next tuesday dentist': 'dentist | Tue 29 Dec',
      'next sunday brunch': 'brunch | Sun 03 Jan 2027',
      'gelecek pazartesi diş': 'diş | Mon 28 Dec',
      'nächsten Montag Zahnarzt': 'Zahnarzt | Mon 28 Dec',
      // The number says which one.
      'next friday 25th dinner': 'dinner | Fri 25 Dec',
      'next friday the 25th dinner': 'dinner | Fri 25 Dec',
      'next friday 1st dinner': 'dinner | Fri 01 Jan 2027',
      'next friday 1 dinner': 'dinner | Fri 01 Jan 2027',
    });
    const weekend = { now: Date.UTC(2026, 11, 26, 8) };
    check({ 'next wednesday dentist': 'dentist | Wed 30 Dec', 'next saturday dentist': 'dentist | Sat 02 Jan 2027' }, weekend);
    const sunday = { now: Date.UTC(2026, 11, 27, 8) };
    check(
      {
        // Tomorrow would be called tomorrow.
        'next monday dentist': 'dentist | Mon 04 Jan 2027',
        'monday next week dentist': 'dentist | Mon 28 Dec',
        'next tuesday dentist': 'dentist | Tue 29 Dec',
        'next sunday brunch': 'brunch | Sun 03 Jan 2027',
      },
      sunday,
    );
    const monday = { now: Date.UTC(2026, 11, 21, 8) };
    check({ 'next monday dentist': 'dentist | Mon 28 Dec', 'next friday dinner': 'dinner | Fri 01 Jan 2027' }, monday);
  });

  it('goes on by the weeks that stand next to a day', () => {
    check({
      'Zahnarzt Freitag in zwei Wochen': 'Zahnarzt | Fri 08 Jan 2027',
      'Zahnarzt Fr in 2 Wochen 9 Uhr': 'Zahnarzt | Fri 08 Jan 2027 09:00-10:00',
      'Kontrolle heute in einer Woche': 'Kontrolle | Tue 29 Dec',
      'Kontrolle heute in 14 Tagen': 'Kontrolle | Tue 05 Jan 2027',
      'dentist friday in two weeks at 9': 'dentist | Fri 08 Jan 2027 09:00-10:00',
      'dentist monday in 4 weeks': 'dentist | Mon 25 Jan 2027',
      'dentist in two weeks on friday': 'dentist | Fri 08 Jan 2027',
      'in 2 Wochen am Freitag um 9 Zahnarzt': 'Zahnarzt | Fri 08 Jan 2027 09:00-10:00',
      'iki hafta sonra cuma saat 10 diş': 'diş | Fri 08 Jan 2027 10:00-11:00',
      "check-up in three weeks' time": 'check-up | Tue 12 Jan 2027',
      'friday of next week lunch': 'lunch | Fri 01 Jan 2027',
      'Montag der nächsten Woche Zahnarzt': 'Zahnarzt | Mon 28 Dec',
      // These weeks are part of the plan.
      'every two weeks on friday 8pm': 'every two weeks | Fri 25 Dec 20:00-21:00',
      'holiday from monday for two weeks': 'holiday from monday for two weeks | Mon 28 Dec',
      'friday week 12 training plan': 'week 12 training plan | Fri 25 Dec',
      'plan next week tomorrow 10am': 'plan next week | Wed 23 Dec 10:00-11:00',
    });
  });

  it('looks past a day that something has been going on since', () => {
    check({
      'no water since monday, call plumber tomorrow 9am': 'no water since monday, call plumber | Wed 23 Dec 09:00-10:00',
      'Klempner morgen anrufen, kein Wasser seit 15 Uhr': 'Klempner anrufen, kein Wasser seit 15 Uhr | Wed 23 Dec',
    });
  });

  it('reads short names next to a time, or after a word like "next"', () => {
    check({
      'so 10:00 Brunch': 'Brunch | Sun 27 Dec 10:00-11:00',
      'Do 18:00 Sport': 'Sport | Thu 24 Dec 18:00-19:00',
      'Kindergeburtstag Sa 14-17 Uhr': 'Kindergeburtstag | Sat 26 Dec 14:00-17:00',
      'yoga sun 9am': 'yoga | Sun 27 Dec 09:00-10:00',
      'per 15:00 diş': 'diş | Thu 24 Dec 15:00-16:00',
      'Fr 9.10 Arzt': 'Arzt | Fri 25 Dec 09:10-10:10',
      'am Mi Schwimmen': 'Schwimmen | Wed 23 Dec',
      'nächsten Di Zahnarzt': 'Zahnarzt | Tue 29 Dec',
    });
  });

  it('reads short names and the number of the day in front of an hour', () => {
    check({
      'Fr um 8 Zahnarzt': 'Zahnarzt | Fri 25 Dec 08:00-09:00',
      'Elternabend Mi um 19': 'Elternabend | Wed 23 Dec 19:00-20:00',
      'Oma So um 15': 'Oma | Sun 27 Dec 15:00-16:00',
      'Mo/Mi um 18 Training': 'Mo/Mi Training | Wed 23 Dec 18:00-19:00',
      'football sat at 10': 'football | Sat 26 Dec 10:00-11:00',
      'Sat at 10 football': 'football | Sat 26 Dec 10:00-11:00',
      'party next sat at 8': 'party | Sat 02 Jan 2027 20:00-21:00',
      'dentist weds at 11': 'dentist | Wed 23 Dec 11:00-12:00',
      'Fr., 15 Uhr Zahnarzt': 'Zahnarzt | Fri 25 Dec 15:00-16:00',
      'Mo, Mi, Fr 18:00 Training': 'Mo, Mi, Fr Training | Fri 25 Dec 18:00-19:00',
      'Praxis offen Mo-Fr 8-16 Uhr': 'Praxis offen Mo-Fr | Fri 25 Dec 08:00-16:00',
      'Paz saat 10 kahvaltı': 'kahvaltı | Sun 27 Dec 10:00-11:00',
      "per 9'da diş": 'diş | Thu 24 Dec 09:00-10:00',
      'dentist on the 24th at 3': 'dentist | Thu 24 Dec 15:00-16:00',
      'Zahnarzt am 5. um 9': 'Zahnarzt | Tue 05 Jan 2027 09:00-10:00',
      'am 24. abends Kirche': 'Kirche | Thu 24 Dec 19:00-20:00',
      "ayın 5'inde saat 9'da diş": 'diş | Tue 05 Jan 2027 09:00-10:00',
    });
  });

  it('reads short names behind the hour as well', () => {
    check({
      'dentist 3pm sat': 'dentist | Sat 26 Dec 15:00-16:00',
      'party at 8 sat': 'party | Sat 26 Dec 20:00-21:00',
      'swim 9:30-10:30 sun': 'swim | Sun 27 Dec 09:30-10:30',
      'Training 18 Uhr Mo': 'Training | Mon 28 Dec 18:00-19:00',
      'Zahnarzt um 8 Fr': 'Zahnarzt | Fri 25 Dec 08:00-09:00',
      'Yoga abends Do': 'Yoga | Thu 24 Dec 19:00-20:00',
      'diş 17:00 cum': 'diş | Fri 25 Dec 17:00-18:00',
      'spor akşam 7 cum': 'spor | Fri 25 Dec 19:00-20:00',
      "dişçi saat 3'te per": 'dişçi | Thu 24 Dec 15:00-16:00',
      'geht es abends so': 'to-do',
    });
  });

  it('knows "next sat" and "nächste Woche Mi", wherever they stand', () => {
    check({
      'next sat dentist 3pm': 'dentist | Sat 02 Jan 2027 15:00-16:00',
      'this sun brunch with Mia': 'brunch with Mia | Sun 27 Dec',
      'on sat dentist at 3': 'dentist | Sat 26 Dec 15:00-16:00',
      'next week on sat party 8pm': 'party | Sat 02 Jan 2027 20:00-21:00',
      'nächste Woche Mi Zahnarzt': 'Zahnarzt | Wed 30 Dec',
      'this sun cream is empty': 'to-do',
    });
  });

  it('goes by the number that stands with the name of a day', () => {
    check({
      'Zahnarzt Do 24. 15 Uhr': 'Zahnarzt | Thu 24 Dec 15:00-16:00',
      'Elternabend Mi 13. um 19 Uhr': 'Elternabend | Wed 13 Jan 2027 19:00-20:00',
      'Mi 13. Elternabend 19 Uhr': 'Elternabend | Wed 13 Jan 2027 19:00-20:00',
      'wed 13 7pm parents evening': 'parents evening | Wed 13 Jan 2027 19:00-20:00',
      'sat 26th party 8pm': 'party | Sat 26 Dec 20:00-21:00',
      'sun 27 brunch 11am': 'brunch | Sun 27 Dec 11:00-12:00',
      'diş per 24 15:00': 'diş | Thu 24 Dec 15:00-16:00',
      'friday 3 beers 8pm': '3 beers | Fri 25 Dec 20:00-21:00',
      'friday 7 to 8pm yoga': 'yoga | Fri 25 Dec 19:00-20:00',
      // The 25th is a Friday.
      'Zahnarzt Do 25. 15 Uhr': 'to-do',
      'dentist thursday 25th 3pm': 'to-do',
      'Mi 14. Elternabend 19 Uhr': 'to-do',
      'table wed 4 7pm': 'to-do',
    });
  });

  it('knows "tomorrow" however it is typed', () => {
    check({
      'dentist tmr 3pm': 'dentist | Wed 23 Dec 15:00-16:00',
      'gym 2moro 9am': 'gym | Wed 23 Dec 09:00-10:00',
      'gym tommorow 9am': 'gym | Wed 23 Dec 09:00-10:00',
      'öbürgün 10:00 toplantı': 'toplantı | Thu 24 Dec 10:00-11:00',
    });
  });

  it('does not book for today what is on a day it cannot read', () => {
    const texts = [
      'Party Fr ab 20 Uhr', 'Praxis Mi bis 12 Uhr', 'Fr: Zahnarzt 9 Uhr', 'Kaffee Fr so gegen 15 Uhr', 'Friseur 14 Uhr 8.',
      'call Ben sat after 3pm', 'sat: football 10am', 'lunch 1pm sat with Mia', 'dentist 3pm 24th',
      'ayın 24ünde 10:00 diş', '24unde 15:00 dis', 'persembeye 15:00 dis', 'yarinki 10:00 toplantisi',
      'jeden 2. Montag 18 Uhr Chor', 'erster Montag im Januar 10 Uhr', 'her 2. pazartesi koro 18:00',
      '1st friday of the month drinks 7pm', 'choir 2nd monday 6pm',
      '24th dentist 3pm', '24. Zahnarzt 15 Uhr', 'Zahnarzt 5. um 15', '5.1 Zahnarzt 15 Uhr', 'dişçi 5.1 15.30',
      'Sa. ab 15 Uhr Party', 'dentist Sat after 3pm', 'per dişçi 15:00', 'dişçi ocak sonunda 15:00', 'ertesi gün 10:00 dişçi',
      'maundy thursday 3pm church', 'nächste Woche so gegen 15 Uhr Zahnarzt',
    ];
    check(Object.fromEntries(texts.map((text) => [text, 'to-do'])));
  });

  it('knows these words from the names of days', () => {
    check({
      'what to do at 5': 'what to do | Tue 22 Dec 17:00-18:00',
      'call Mo at 5': 'call Mo | Tue 22 Dec 17:00-18:00',
      "arabayı sat saat 9'da": 'arabayı sat | Tue 22 Dec 09:00-10:00',
      'we sat at 3 different tables': 'to-do',
      'So um 10 Leute einladen': 'to-do',
      'Do um 5 cm kürzen': 'to-do',
      'komme so gegen 18 Uhr': 'to-do',
      'can we do 3pm': 'can we do | Tue 22 Dec 15:00-16:00',
      'so 3pm works': 'so works | Tue 22 Dec 15:00-16:00',
      '30th birthday party 8pm': '30th birthday party | Tue 22 Dec 20:00-21:00',
      '5. Klasse Elternabend 19 Uhr': '5. Klasse Elternabend | Tue 22 Dec 19:00-20:00',
      'per Mail nachfragen 15 Uhr': 'per Mail nachfragen | Tue 22 Dec 15:00-16:00',
      'Fr um 5 vor 12 Ben treffen': 'to-do',
    });
  });

  it('reads them as numbers', () => {
    check({
      'party 22.12.': 'party | Tue 22 Dec',
      '31.12 party': 'party | Thu 31 Dec',
      'Zahnarzt am 3.5': 'Zahnarzt | Mon 03 May 2027',
      'Fr, 25.12. Weihnachten': 'Weihnachten | Fri 25 Dec',
      'Fr 8.01 Arzt': 'Arzt | Fri 08 Jan 2027',
      'İş yemeği 25 aralık 19:00': 'İş yemeği | Fri 25 Dec 19:00-20:00',
      'dentist on jan 3 with mia': 'dentist with mia | Sun 03 Jan 2027',
      'Abendessen mit Jan 20:00': 'Abendessen mit Jan | Tue 22 Dec 20:00-21:00',
      'dentist on the 24th at 3pm': 'dentist | Thu 24 Dec 15:00-16:00',
      'Zahnarzt am 24. um 15 Uhr': 'Zahnarzt | Thu 24 Dec 15:00-16:00',
      'Friday 25th dinner': 'dinner | Fri 25 Dec',
      'wed 2 tickets': '2 tickets | Wed 23 Dec',
      'birthday 29.2.': 'birthday | Tue 29 Feb 2028',
      'dentist 1/5 at 2': 'dentist | Sat 01 May 2027 14:00-15:00',
      'Zahnarzt 5.1 um 9': 'Zahnarzt | Tue 05 Jan 2027 09:00-10:00',
      'diş 5 ocakta 15:00': 'diş | Tue 05 Jan 2027 15:00-16:00',
      '24.12., 9.10 Zahnarzt': 'Zahnarzt | Thu 24 Dec 09:10-10:10',
      'toplantı 2 saat 24 aralık': 'toplantı 2 saat | Thu 24 Dec',
    });
  });

  it('knows them next to a time, however both are written', () => {
    const dates = ['15.1.', '15.01.2027', '15/1', '2027-01-15', '15-Jan-2027', '15 Jan', 'January 15th, 2027', 'the 15th of January', '15. Jan.', '15 ocak'];
    const days = ['', 'friday ', 'Fri, ', 'Fr. ', 'Fr., ', 'am Freitag, den ', 'cuma '];
    const times = ['3pm', 'at 3', '15.00 Uhr', "saat 15:00'te"];
    const wrong: string[] = [];
    for (const day of days.flatMap((name) => dates.map((date) => name + date))) {
      for (const time of times) {
        const texts = [`${day}, ${time} dentist`, `dentist ${day} ${time}`, `${time} ${day}: dentist`, `dentist ${time}, ${day}`];
        wrong.push(...texts.filter((text) => read(text) !== 'dentist | Fri 15 Jan 2027 15:00-16:00'));
      }
    }
    expect(wrong).toEqual([]);
  });

  it('knows a month from a person', () => {
    check({
      'dentist Jan 15 at 3 with Mia': 'dentist with Mia | Fri 15 Jan 2027 15:00-16:00',
      'dentist jan 15 in the morning': 'dentist | Fri 15 Jan 2027 09:00-10:00',
      'lunch may 5 at noon': 'lunch | Wed 05 May 2027 12:00-13:00',
      'ask June 2 questions at noon': 'to-do',
      'flight Mar 5 to Berlin 7am': 'flight to Berlin | Fri 05 Mar 2027 07:00-08:00',
      'call Jan 15:30': 'call Jan | Tue 22 Dec 15:30-16:30',
      'call Jan 3-4pm': 'call Jan | Tue 22 Dec 15:00-16:00',
      'call Jan 3 times at 5': 'call Jan 3 times | Tue 22 Dec 17:00-18:00',
    });
  });

  it('takes a weekday and the date next to it for one day', () => {
    check({
      'Friday January 15 dentist 3pm': 'dentist | Fri 15 Jan 2027 15:00-16:00',
      'Monday, Jan 4: back to school': 'back to school | Mon 04 Jan 2027',
      'Sat Jan 9 Mia party 2-4pm': 'Mia party | Sat 09 Jan 2027 14:00-16:00',
      "Thursday December 31 party at Ada's": "party | Thu 31 Dec | Ada's",
      'friday (jan 15) dentist': 'dentist | Fri 15 Jan 2027',
      'Freitag, der 25. Zahnarzt': 'Zahnarzt | Fri 25 Dec',
      'am Freitag, dem 8.1., Zahnarzt 9 Uhr': 'Zahnarzt | Fri 08 Jan 2027 09:00-10:00',
      'send Jan 3 photos friday': 'send Jan 3 photos | Fri 25 Dec',
      'meeting at 3 friday jan 15': 'meeting | Fri 15 Jan 2027 15:00-16:00',
    });
  });

  it('takes a number next to a day for the time', () => {
    check({
      'tomorrow 9.10 dentist': 'dentist | Wed 23 Dec 09:10-10:10',
      'friday 10-12 workshop': 'workshop | Fri 25 Dec 10:00-12:00',
      'friday 3-5 tea': 'tea | Fri 25 Dec 15:00-17:00',
      'friday buy 10-12 eggs': 'buy 10-12 eggs | Fri 25 Dec',
      'friday 2-3 beers': '2-3 beers | Fri 25 Dec',
      'friday pay Cem 12.50': 'pay Cem 12.50 | Fri 25 Dec',
    });
  });

  it('puts the month first where that is usual, if there is a slash', () => {
    check({ 'party 12/9': 'party | Sun 12 Sep 2027' });
    check(
      { 'party 12/9': 'party | Thu 09 Dec 2027', 'party 25/12': 'party | Fri 25 Dec', 'party 24.12.': 'party | Thu 24 Dec' },
      { dateOrder: 'mdy' },
    );
  });

  it('takes the first of the days from one to another, and leaves both in the title', () => {
    const ranges = [
      '24.12. - 2.1.', '24.12.-02.01.', '24/12 - 2/1', '24.12.2026 bis 02.01.2027', '2026-12-24 to 2027-01-02', '24 dec to 2 jan',
      'dec 24-jan 2', 'December 24th until January 2nd', '24-Dec-2026 - 2-Jan-2027', 'the 24th of December to the 2nd of January',
      'dec 24 through 2 jan', 'vom 24. Dezember bis zum 2. Januar', '24 aralık - 2 ocak',
    ];
    check(Object.fromEntries(ranges.map((range) => [`holiday ${range}`, `holiday ${range} | Thu 24 Dec`])));
    check(Object.fromEntries(ranges.map((range) => [`${range}, 17:00 party`, `${range} party | Thu 24 Dec 17:00-18:00`])));
  });

  it('takes a range in front of a month for days, not for hours', () => {
    check({
      'holiday from 3 to 10 january': 'holiday from 3 to 10 january | Sun 03 Jan 2027',
      'holiday between 3 and 10 january': 'holiday between 3 and 10 january | Sun 03 Jan 2027',
      'holiday from the 3rd to the 10th of january': 'holiday from the 3rd to the 10th of january | Sun 03 Jan 2027',
      'camp from 2 to 4 january 5pm': 'camp from 2 to 4 january | Sat 02 Jan 2027 17:00-18:00',
      'Urlaub von 3 bis 10 Januar': 'Urlaub von 3 bis 10 Januar | Sun 03 Jan 2027',
      'Urlaub von 3.01 bis 10.01': 'Urlaub von 3.01 bis 10.01 | Sun 03 Jan 2027',
      'Urlaub vom 3. bis zum 10. Januar': 'Urlaub vom 3. bis zum 10. Januar | Sun 03 Jan 2027',
      '3 ile 10 ocak arası tatil': '3 ile 10 ocak arası tatil | Sun 03 Jan 2027',
      'course dec 23 to 3rd of january': 'course dec 23 to 3rd of january | Wed 23 Dec',
      // It begins in December, which is not what it says.
      'trip from 28 to 2 january': 'to-do',
      'Urlaub 28.-2.1.': 'to-do',
      // Here the month has a day of its own.
      'work from 9 to 5 dec 28': 'work | Mon 28 Dec 09:00-17:00',
      'Handwerker von 8 bis 12 am 4. Januar': 'Handwerker | Mon 04 Jan 2027 08:00-12:00',
      'um 8 bis 10 Uhr Mai anrufen': 'Mai anrufen | Wed 23 Dec 08:00-10:00',
    });
  });

  it('reads none out of a street, a web address or a name', () => {
    check({
      'Treffen Straße des 17. Juni um 14 Uhr': 'Treffen Straße des 17. Juni | Tue 22 Dec 14:00-15:00',
      '19 Mayıs Mahallesi yarın 10:00 taşınma': '19 Mayıs Mahallesi taşınma | Wed 23 Dec 10:00-11:00',
      'monday.com demo friday 10am': 'monday.com demo | Fri 25 Dec 10:00-11:00',
      'write to friday@example.com tomorrow': 'write to friday@example.com | Wed 23 Dec',
      'Frau Freitag am Montag um 10 anrufen': 'Frau Freitag anrufen | Mon 28 Dec 10:00-11:00',
      'Freitag Rechnung 12.30': 'Rechnung 12.30 | Fri 25 Dec',
      // These are days and times all the same.
      'Zahnarzt am 17. Juni': 'Zahnarzt | Thu 17 Jun 2027',
      'toplantı 5 ocak okulda': 'toplantı okulda | Tue 05 Jan 2027',
      'Ben anrufen.Freitag 10 Uhr': 'Ben anrufen. | Fri 25 Dec 10:00-11:00',
      'Rechnung um 12.30': 'Rechnung | Tue 22 Dec 12:30-13:30',
      'pick up ticket at 5': 'pick up ticket | Tue 22 Dec 17:00-18:00',
    });
  });

  it('keeps in the title what a plan has no place for', () => {
    check({
      'return books by friday': 'return books by friday | Fri 25 Dec',
      'bis 15 Uhr Paket abholen': 'bis 15 Uhr Paket abholen | Tue 22 Dec 15:00-16:00',
      'yarın akşama kadar rapor': 'akşama kadar rapor | Wed 23 Dec 19:00-20:00',
      'book table for friday 8pm': 'book table for friday | Fri 25 Dec 20:00-21:00',
      'yoga every friday 18:00': 'yoga every friday | Fri 25 Dec 18:00-19:00',
      'freitags 18:00 Yoga': 'freitags Yoga | Fri 25 Dec 18:00-19:00',
      'monday and wednesday yoga': 'monday and wednesday yoga | Mon 28 Dec',
      'fri/sat trip': 'fri/sat trip | Fri 25 Dec',
      'Urlaub 24.12.-27.12.': 'Urlaub 24.12.-27.12. | Thu 24 Dec',
      'Urlaub 24.-27.12.': 'Urlaub 24.-27.12. | Thu 24 Dec',
      'trip dec 28 - jan 3': 'trip dec 28 - jan 3 | Mon 28 Dec',
      'trip dec 28 through jan 3': 'trip dec 28 through jan 3 | Mon 28 Dec',
      'Urlaub 24.12. - 02.01.': 'Urlaub 24.12. - 02.01. | Thu 24 Dec',
      'Urlaub 24.12. bis zum 2.1.': 'Urlaub 24.12. bis zum 2.1. | Thu 24 Dec',
      'Müllabfuhr 05.01., 12.01.': 'Müllabfuhr 05.01., 12.01. | Tue 05 Jan 2027',
      'sale through dec 31': 'sale through dec 31 | Thu 31 Dec',
      'trip december 24/25 7pm': 'trip december 24/25 | Thu 24 Dec 19:00-20:00',
      'pills 8:00 and 20:00': 'pills 8:00 and 20:00 | Wed 23 Dec 08:00-09:00',
      'run 30 min tomorrow': 'run 30 min | Wed 23 Dec',
      'pazar kahvaltısı': 'pazar kahvaltısı | Sun 27 Dec',
    });
  });
});

describe('parts of the day', () => {
  it('reads them behind a day, and after a word like "this"', () => {
    check({
      'heute abend Kino': 'Kino | Tue 22 Dec 19:00-20:00',
      'bu akşam sinema': 'sinema | Tue 22 Dec 19:00-20:00',
      'akşam sinema': 'sinema | Tue 22 Dec 19:00-20:00',
      'Freitag morgen Arzt': 'Arzt | Fri 25 Dec 09:00-10:00',
      'Freitagabend Kino': 'Kino | Fri 25 Dec 19:00-20:00',
      'çarşamba akşamı halı saha': 'halı saha | Wed 23 Dec 19:00-20:00',
      'call at noon': 'call | Tue 22 Dec 12:00-13:00',
      'Date night friday': 'Date night | Fri 25 Dec',
      '20:00 akşam yemeği': 'akşam yemeği | Tue 22 Dec 20:00-21:00',
    });
  });

  it('knows by them which eight is meant', () => {
    check({
      'movie tonight at 8': 'movie | Tue 22 Dec 20:00-21:00',
      'tonight 8-10 cards': 'cards | Tue 22 Dec 20:00-22:00',
      '8 in the evening call': 'call | Tue 22 Dec 20:00-21:00',
      'abends um 8 Anruf': 'Anruf | Tue 22 Dec 20:00-21:00',
      'yarın akşam 8de yemek': 'yemek | Wed 23 Dec 20:00-21:00',
      "yarın sabah 8'de kahvaltı": 'kahvaltı | Wed 23 Dec 08:00-09:00',
      'gece 3 uçuş': 'uçuş | Wed 23 Dec 03:00-04:00',
    });
    check({ 'gece 3 uçuş': 'uçuş | Tue 22 Dec 03:00-04:00' }, { now: at(0, 30) });
  });

  it('takes no other number next to them for the hour', () => {
    check({
      'table for 2 tonight at 8': 'table for 2 | Tue 22 Dec 20:00-21:00',
      'table for 4 tonight at 7': 'table for 4 | Tue 22 Dec 19:00-20:00',
      'dinner for 6 tonight': 'dinner for 6 | Tue 22 Dec 19:00-20:00',
      'movie with 3 tonight at 8': 'movie with 3 | Tue 22 Dec 20:00-21:00',
      'take 2 tonight': 'take 2 | Tue 22 Dec 19:00-20:00',
      'Formula 1 tonight': 'Formula 1 | Tue 22 Dec 19:00-20:00',
      'channel 5 tonight at 9': 'channel 5 | Tue 22 Dec 21:00-22:00',
      'watch ep 3 tonight': 'watch ep 3 | Tue 22 Dec 19:00-20:00',
      'friday night 2 pizzas': '2 pizzas | Fri 25 Dec 21:00-22:00',
      'abends 2 Tabletten': '2 Tabletten | Tue 22 Dec 19:00-20:00',
      "bu akşam 6 kişilik masa saat 8'de": '6 kişilik masa | Tue 22 Dec 20:00-21:00',
      '3 gece otel ayırt': 'to-do',
      '7 tonight cards': 'cards | Tue 22 Dec 19:00-20:00',
      '3 in the morning alarm': 'alarm | Wed 23 Dec 03:00-04:00',
    });
  });

  it('knows by them which seven is meant, even where they stay in the title', () => {
    check({
      'run every morning at 7': 'run every morning | Wed 23 Dec 07:00-08:00',
      'jeden Morgen um 7 laufen': 'jeden Morgen laufen | Wed 23 Dec 07:00-08:00',
      "her sabah 7'de koşu": 'her sabah koşu | Wed 23 Dec 07:00-08:00',
      'medicine every night at 11': 'medicine every night | Tue 22 Dec 23:00-00:00',
      'every evening 8:30 pills': 'every evening pills | Tue 22 Dec 20:30-21:30',
      "her gece 3'te mama": 'her gece mama | Wed 23 Dec 03:00-04:00',
      'morning run at 7': 'morning run | Wed 23 Dec 07:00-08:00',
      'evening class friday at 7': 'evening class | Fri 25 Dec 19:00-20:00',
      'evening dress friday at 10': 'evening dress | Fri 25 Dec 10:00-11:00',
      'Abendessen morgen um 7': 'Abendessen | Wed 23 Dec 19:00-20:00',
      'Nachtschicht Freitag um 10': 'Nachtschicht | Fri 25 Dec 22:00-23:00',
      'Sonnabend um 9 Markt': 'Markt | Sat 26 Dec 09:00-10:00',
      "sabah koşusu 7'de": 'sabah koşusu | Wed 23 Dec 07:00-08:00',
      'evening train 6:20': 'evening train | Tue 22 Dec 18:20-19:20',
      // No such hour in that part of the day.
      'morning coat at 3': 'morning coat | Tue 22 Dec 15:00-16:00',
      'every morning 7pm': 'every morning | Tue 22 Dec 19:00-20:00',
    });
  });

  it('means the rest of this evening when it is evening', () => {
    check(
      {
        'tonight cards': 'cards | Tue 22 Dec 21:00-22:00',
        'dinner at 8': 'dinner | Wed 23 Dec 20:00-21:00',
        'tuesday 18:00 gym': 'gym | Tue 29 Dec 18:00-19:00',
        'dienstag 21:00 gym': 'gym | Tue 22 Dec 21:00-22:00',
        'party 22.12.': 'party | Tue 22 Dec',
      },
      { now: at(20, 30) },
    );
  });
});

describe('places', () => {
  it('reads them behind an @, and at the end', () => {
    check({
      'dinner @ Mama Trattoria friday 8pm': 'dinner | Fri 25 Dec 20:00-21:00 | Mama Trattoria',
      "dinner at Mia's friday 8pm": "dinner | Fri 25 Dec 20:00-21:00 | Mia's",
      "dinner at Mia's friday with Ben": "dinner at Mia's with Ben | Fri 25 Dec",
      'Essen bei Oma 18:00': 'Essen | Tue 22 Dec 18:00-19:00 | Oma',
      'mail a@b.de tomorrow': 'mail a@b.de | Wed 23 Dec',
    });
  });

  it('leaves no brackets and commas behind', () => {
    check({
      'party (friday 8pm)': 'party | Fri 25 Dec 20:00-21:00',
      'dinner, friday 8pm, with Ben': 'dinner with Ben | Fri 25 Dec 20:00-21:00',
      'Montag, 28.12., 9 Uhr Kita': 'Kita | Mon 28 Dec 09:00-10:00',
    });
  });
});

it('never loses a word, whatever is put together', () => {
  const phrases =
    'dinner with Mia and Ben|call mum|buy 2 milk|3 l milk|12.50 €|1/2|room 5|so|do|am|per|sat|sun cream|yemek|annemi ara|akşam yemeği|the|a|on|at|um|saat|every|by|bis|her|next|coming|this|bu|for|İş|-|,|(|)|and|friday|Freitag|cuma günü|Do|tomorrow|morgen|yarın|in 3 days|2 hafta sonra|next week|24.12.|24.12.2026|1.5|9.30|12/24|3 jan|jan 3|3-5 january|2026-12-24|on the 24th|8pm|19:00|15 Uhr|8-10pm|10:00-12:00|from 9 to 5|10-12|at 5|saat 5te|halb 9|morning|evening|akşam|gece|abends|tonight|2 hours|for 90 min|1 h 30 min|@ Mama Trattoria|at Bonanza|a@b.de|!|24/7|7|Fr|weds|week|from|in two weeks|in zwei Wochen|every morning|jeden Morgen|yesterday|2|first|Rechnung|from 3 to 10 january|december 24|black friday|Straße des 17. Juni|19 mayıs caddesi|monday.com'.split(
      '|',
    );
  // What may go with a date, because it means nothing without one.
  const small = new Set('on the am this bu next coming in at around'.split(' '));
  const wordsOf = (text: string) =>
    text
      .replace(/İ/g, 'i')
      .toLowerCase()
      .split(/[^\p{L}\p{N}.:/€'@]+/u)
      .map((word) => word.replace(/^[.:/'@]+|[.:/']+$/g, ''))
      .filter(Boolean);

  let seed = 1;
  const random = (below: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * below);
  };
  for (let round = 0; round < 5000; round++) {
    const text = Array.from({ length: 1 + random(7) }, () => phrases[random(phrases.length)]).join(' ');
    const { title, startsAt, endsAt, location, matched } = parseQuickAdd(text, { now: at(random(24)), utcOffsetMinutes: 60 });
    const kept = wordsOf([title, location, ...matched.map((match) => match.text)].join(' '));
    expect(wordsOf(text).filter((word) => !small.has(word) && !kept.includes(word)), text).toEqual([]);
    if (startsAt !== null) expect(endsAt! - startsAt, text).toBeGreaterThan(0);
  }
});
