import { describe, expect, it } from 'vitest';
import { legalPage, type LegalFacts, type LegalPage } from '../src/legal.js';

const PAGES: LegalPage[] = ['home', 'privacy', 'imprint', 'called'];
const LANGUAGES = ['de', 'en', 'tr'] as const;
const SERVICES = ['telnyx', 'twilio', 'retell', 'simulated'] as const;

const FACTS: LegalFacts = {
  publisher: {
    name: 'Max Mustermann',
    address: 'Musterstraße 1, 12345 Musterstadt',
    email: 'privacy@example.com',
    more: ['Phone: +49 30 000000', 'VAT ID: DE000000000'],
    privacyOfficer: null,
  },
  hosting: 'Muster-Hosting GmbH, Berlin – data centre in Germany',
  phoneService: 'telnyx',
  letters: true,
  keepDays: 30,
  countries: ['+49', '+90'],
  callingHours: { from: 8, to: 21 },
};

/** Servers that differ in everything a page can depend on. */
const SERVERS: LegalFacts[] = SERVICES.flatMap((phoneService) => [
  { ...FACTS, phoneService, logDays: 14 },
  { ...FACTS, phoneService, letters: false, countries: ['+49'], callingHours: null },
  { ...FACTS, phoneService, publisher: null, hosting: null, countries: [] },
]);

/** What somebody reads on the page: without the markup, with the characters it stands for. */
function words(html: string): string {
  return html
    .replace(/<style>[\s\S]*?<\/style>/, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

/** The page between the two rows of links. */
function main(html: string): string {
  return html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
}

function links(html: string): string[] {
  return [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? '');
}

/** One page as somebody reads it. */
function read(page: LegalPage, language: (typeof LANGUAGES)[number], facts: Partial<LegalFacts> = {}) {
  return words(legalPage(page, language, { ...FACTS, ...facts }));
}

describe('legalPage', () => {
  it('is a whole page in the language asked for', () => {
    for (const page of PAGES) {
      for (const language of LANGUAGES) {
        const html = legalPage(page, language, FACTS);
        expect(html).toMatch(/^<!doctype html>\n<html lang="(de|en|tr)">/);
        expect(html).toContain(`<html lang="${language}">`);
        expect(html).toMatch(/<\/html>\n$/);
        expect(html.match(/<h1>/g)).toHaveLength(1);
        expect(html).not.toMatch(/undefined|null|NaN|\[object|\$\{/);
      }
    }
  });

  it('says the same in all three languages', () => {
    // The same headings, paragraphs, list items and links in the same order,
    // and the same numbers: articles, days, hours, years.
    const shape = (html: string) => (main(html).match(/<(h\d|p|li|a|address|div)\b/g) ?? []).join('');
    const numbers = (html: string) =>
      (words(main(html)).match(/\d+/g) ?? []).filter((number) => number !== '00').join(' ');

    for (const facts of SERVERS) {
      for (const page of PAGES) {
        const [german = '', ...others] = LANGUAGES.map((language) => legalPage(page, language, facts));
        for (const other of others) {
          expect(shape(other)).toBe(shape(german));
          expect(numbers(other).split(' ').sort()).toEqual(numbers(german).split(' ').sort());
        }
      }
    }
  });

  it('shows the day the texts were last changed', () => {
    for (const page of PAGES) {
      expect(read(page, 'en')).toContain('As of: 25 December 2026');
      expect(read(page, 'de')).toContain('Stand: 25. Dezember 2026');
      expect(read(page, 'tr')).toContain('Son güncelleme: 25 Aralık 2026');
    }
  });

  it('links to the same page in the other languages, and to the other pages', () => {
    const called = legalPage('called', 'de', FACTS);
    expect(links(called)).toEqual(expect.arrayContaining(['/called/en', '/called/tr']));
    expect(links(called)).toEqual(
      expect.arrayContaining(['/privacy/de', '/imprint/de', '/?lang=de']),
    );
    expect(links(called)).not.toContain('/called/de');

    const home = legalPage('home', 'tr', FACTS);
    expect(links(home)).toEqual([
      '/?lang=de',
      '/?lang=en',
      '/called/tr',
      '/privacy/tr',
      '/imprint/tr',
    ]);
  });

  it('runs nothing, stores nothing and loads nothing', () => {
    for (const facts of SERVERS) {
      for (const page of PAGES) {
        const html = legalPage(page, 'en', facts);
        expect(html).not.toMatch(/<(script|link|img|iframe|form|input|object|embed|svg)\b/i);
        expect(html).not.toMatch(/\bsrc=|\bon\w+=|url\(|@import|cookie\s*=/i);
        // Addresses outside this server are only ever links somebody can tap.
        const outside = html.match(/https?:\/\/[^"<\s]*/g) ?? [];
        expect(outside).toEqual(links(html).filter((link) => link.startsWith('http')));
        expect(outside.every((link) => link.startsWith('https://'))).toBe(true);
      }
    }
  });

  it('shows what stands in the settings, and never as markup', () => {
    const filledWith = (text: string): LegalFacts => ({
      ...FACTS,
      publisher: { name: text, address: text, email: text, more: [text], privacyOfficer: text },
      hosting: text,
      countries: [text],
    });
    const hostile = `"><script>alert('1')</script><b>&amp;`;
    const tags = (html: string) =>
      (html.match(/<[^>]*>/g) ?? []).map((tag) => tag.replace(/"mailto:[^"]*"/, '"mailto:"'));

    for (const page of PAGES) {
      for (const language of LANGUAGES) {
        const html = legalPage(page, language, filledWith(hostile));
        expect(tags(html)).toEqual(tags(legalPage(page, language, filledWith('harmless'))));
      }
    }
    // It is still there to be read, just as it was typed.
    for (const page of ['privacy', 'imprint', 'called'] as const) {
      expect(read(page, 'en', filledWith(hostile))).toContain(hostile);
    }
    expect(read('called', 'en', filledWith(hostile))).toContain(`Only numbers that start with ${hostile}`);
  });

  it('makes the e-mail address a link that carries nothing but the address', () => {
    expect(links(legalPage('imprint', 'de', FACTS))).toContain('mailto:privacy@example.com');
    const publisher = { ...FACTS.publisher!, email: 'privacy@example.com?bcc=a@example.com&body=x' };
    expect(links(legalPage('imprint', 'de', { ...FACTS, publisher }))).toContain(
      'mailto:privacy@example.com%3Fbcc%3Da@example.com%26body%3Dx',
    );
  });

  it('uses the quotation marks and apostrophes of each language', () => {
    for (const facts of SERVERS) {
      for (const page of PAGES) {
        const [german, english, turkish] = LANGUAGES.map((language) => read(page, language, facts));
        for (const text of [german, english, turkish]) expect(text).not.toMatch(/["']/);
        expect(german).not.toMatch(/”|’/);
        expect(english).not.toMatch(/„/);
        expect(turkish).not.toMatch(/„/);
      }
    }
    expect(read('privacy', 'de')).toContain('„Alle meine Daten löschen“');
    expect(read('privacy', 'en')).toContain('“Delete all my data”');
    expect(read('privacy', 'tr')).toContain('“Tüm verilerimi sil”');
  });

  it('keeps together what belongs together at the end of a line', () => {
    for (const facts of SERVERS) {
      for (const page of PAGES) {
        for (const language of LANGUAGES) {
          expect(legalPage(page, language, facts)).not.toMatch(
            /\b(Art\.|Abs\.|lit\.|Nr\.|No\.|md\.|Artikel|Article) [\da-z]|\d (Tage|Uhr|gün|saat)| →/,
          );
        }
      }
    }
    expect(legalPage('privacy', 'de', FACTS)).toContain('Art.\u00a06 Abs.\u00a01 lit.\u00a0b DSGVO');
    expect(legalPage('privacy', 'de', FACTS)).toContain('nach 30\u00a0Tagen');
  });

  it('never names a model, only Claude, the AI of Anthropic', () => {
    for (const facts of SERVERS) {
      for (const page of PAGES) {
        for (const language of LANGUAGES) {
          expect(read(page, language, facts)).not.toMatch(/opus|sonnet|haiku|fable|gpt|gemini/i);
        }
      }
    }
  });
});

describe('a server whose owner has not filled in who they are', () => {
  it('says so on every page, and that it is not meant for other people yet', () => {
    const facts = { publisher: null, hosting: null };
    for (const page of PAGES) {
      expect(read(page, 'en', facts)).toContain('this server is not meant for other people');
      expect(read(page, 'de', facts)).toContain('ist dieser Server nicht für andere Menschen gedacht');
      expect(read(page, 'tr', facts)).toContain('bu sunucu başkalarının kullanımı için değildir');
      expect(legalPage(page, 'en', { ...FACTS, ...facts })).not.toContain('mailto:');
    }
  });

  it('says nothing of the kind once the details are there', () => {
    for (const page of PAGES) {
      expect(read(page, 'en')).not.toContain('still missing');
      expect(read(page, 'en')).not.toContain('not meant for other people');
    }
  });
});

describe('the front page', () => {
  it('asks first whether you were called', () => {
    for (const language of LANGUAGES) {
      const page = main(legalPage('home', language, { ...FACTS, publisher: null }));
      expect(page.indexOf(`href="/called/${language}"`)).toBeGreaterThan(-1);
      expect(page.indexOf(`href="/called/${language}"`)).toBeLessThan(page.indexOf('<h1>'));
    }
  });

  it('speaks of letters only where Claude is set up', () => {
    expect(read('home', 'en')).toContain('explains letters');
    expect(read('home', 'en', { letters: false })).not.toContain('letters');
  });

  it('says when calls are only simulated', () => {
    expect(read('home', 'en')).not.toContain('simulated');
    expect(read('home', 'en', { phoneService: 'simulated' })).toContain('no phone rings');
    expect(read('home', 'de', { phoneService: 'simulated' })).toContain('Kein Telefon klingelt');
    expect(read('home', 'tr', { phoneService: 'simulated' })).toContain('hiçbir telefon çalmıyor');
  });
});

describe('the imprint', () => {
  it('shows the name, the address line by line, the e-mail address and the further lines', () => {
    expect(legalPage('imprint', 'de', FACTS)).toContain(
      [
        '<address>Max Mustermann',
        'Musterstraße 1',
        '12345 Musterstadt',
        '<a href="mailto:privacy@example.com">privacy@example.com</a>',
        'Phone: +49 30 000000',
        'VAT ID: DE000000000</address>',
      ].join('<br>\n'),
    );
  });

  it('keeps the further lines to itself', () => {
    expect(read('privacy', 'en')).not.toContain('VAT ID');
    expect(read('called', 'en')).not.toContain('VAT ID');
  });

  it('has no line that nobody needs', () => {
    for (const language of LANGUAGES) {
      expect(legalPage('imprint', language, FACTS)).not.toMatch(/consumers\/odr|https?:\/\//);
    }
  });
});

/** Company names that belong to one phone service only. */
const OF_SERVICE = {
  telnyx: ['Telnyx LLC', 'Google', 'Microsoft'],
  twilio: ['Twilio Ireland Limited', 'Twilio Inc.', 'ElevenLabs'],
  retell: ['Retell AI, Inc.'],
  simulated: [],
};

describe.each(['privacy', 'called'] as const)('%s: who gets the data', (page) => {
  it('names the phone service in use, and no other', () => {
    for (const phoneService of SERVICES) {
      for (const language of LANGUAGES) {
        const text = read(page, language, { phoneService });
        for (const [service, names] of Object.entries(OF_SERVICE)) {
          for (const name of names) {
            if (service === phoneService) expect(text).toContain(name);
            else expect(text).not.toContain(name);
          }
        }
        expect(text.includes('Deepgram')).toBe(['telnyx', 'twilio'].includes(phoneService));
      }
    }
  });

  it('speaks of a recording only where the phone service makes one', () => {
    for (const phoneService of ['telnyx', 'twilio'] as const) {
      expect(read(page, 'en', { phoneService })).toContain('Yaver makes and keeps no sound recording');
      expect(read(page, 'en', { phoneService })).not.toContain('records the sound');
    }
    expect(read(page, 'en', { phoneService: 'retell' })).toContain('records the sound');
    expect(read(page, 'en', { phoneService: 'retell' })).not.toContain('no sound recording');
    expect(read(page, 'en', { phoneService: 'simulated' })).not.toMatch(/sound recording|records/);
  });

  it('does not promise that nobody ever records or checks a call', () => {
    expect(read(page, 'en')).toContain('Telnyx may record samples of calls');
    expect(read(page, 'de')).toContain('Telnyx darf Anrufe stichprobenartig aufzeichnen');
    expect(read(page, 'tr')).toContain('aramalardan örnekler kaydedebilir');
    expect(read(page, 'en', { phoneService: 'retell' })).toContain('calls for its own purposes');
  });

  it('says for each company on what the transfer to the USA rests', () => {
    // Certified under the EU-US Data Privacy Framework are Telnyx and Twilio, not Retell and Anthropic.
    const text = (phoneService: LegalFacts['phoneService']) => read(page, 'en', { phoneService });
    expect(text('telnyx')).toContain('Telnyx LLC is certified');
    expect(text('twilio')).toContain('Twilio Inc. is certified');
    expect(text('retell')).toContain('Retell AI’s data processing agreement contains the EU Standard');
    expect(text('retell')).not.toContain('certified');
    expect(text('simulated')).not.toContain('certified');
    for (const phoneService of SERVICES) {
      expect(text(phoneService)).toContain('Anthropic stores the data in the USA');
      expect(text(phoneService)).toContain('its contract contains the EU Standard Contractual Clauses');
    }
  });

  it('says what holds should a certification end: clauses at Telnyx, rules of its own at Twilio', () => {
    const rules = 'https://www.twilio.com/en-us/legal/binding-corporate-rules';
    for (const phoneService of SERVICES) {
      for (const language of LANGUAGES) {
        const html = legalPage(page, language, { ...FACTS, phoneService });
        expect(words(html).includes('Binding Corporate Rules')).toBe(phoneService === 'twilio');
        expect(links(html).includes(rules)).toBe(phoneService === 'twilio');
      }
    }
    expect(read(page, 'en')).toContain('Telnyx’s contract also contains the EU Standard');
  });

  it('sends readers to what Anthropic says about business customers, in German where it can', () => {
    for (const language of LANGUAGES) {
      const about = links(legalPage(page, language, FACTS)).filter((link) => /anthropic|claude/.test(link));
      expect(about[0]).toMatch(
        language === 'de'
          ? /^https:\/\/privacy\.claude\.com\/de\/articles\/7996866-/
          : /^https:\/\/privacy\.claude\.com\/en\/articles\/7996866-/,
      );
      // That one leaves out what happens for business customers.
      expect(about).not.toContain('https://www.anthropic.com/legal/privacy');
    }
    expect(read(page, 'en')).toContain('for up to two years, and the rating those systems gave it for up to seven years');
    expect(read(page, 'de')).toContain('bis zu zwei Jahre gespeichert und die Bewertung durch diese Systeme bis zu sieben Jahre');
    expect(read(page, 'tr')).toContain('metin iki yıla kadar, bu sistemlerin verdiği değerlendirme puanları ise yedi yıla kadar');
  });

  it('tells of Claude in every real call, and leaves it out where it has no part', () => {
    for (const phoneService of ['telnyx', 'twilio', 'retell'] as const) {
      expect(read(page, 'en', { phoneService, letters: false })).toContain('Anthropic Ireland');
    }
    const quiet = read(page, 'en', { phoneService: 'simulated', letters: false, hosting: null });
    expect(quiet).not.toMatch(/Claude|Anthropic/);
    // All that is left there are the help pages of the app.
    expect(quiet.replaceAll('GitHub, Inc. (USA)', '')).not.toContain('USA');
  });

  it('says who decides what Yaver says', () => {
    expect(read(page, 'en', { phoneService: 'telnyx' })).toContain('it decides what Yaver says');
    expect(read(page, 'en', { phoneService: 'twilio' })).toContain('it decides what Yaver says');
    expect(read(page, 'en', { phoneService: 'retell' })).not.toContain('it decides what Yaver says');
    expect(read(page, 'en', { phoneService: 'retell' })).toContain('leads the conversation itself');
  });

  it('prints the line about the hosting company as it is, or does without', () => {
    expect(read(page, 'tr')).toContain('Muster-Hosting GmbH, Berlin – data centre in Germany');
    expect(read(page, 'en', { hosting: null })).toContain('The server runs at a hosting company.');
  });

  it('puts in how long a task is kept', () => {
    expect(read(page, 'en', { keepDays: 30 })).toContain('30 days');
    expect(read(page, 'de', { keepDays: 90 })).toContain('nach 90 Tagen');
    expect(read(page, 'tr', { keepDays: 45 })).toContain('45 gün');
    expect(read(page, 'en', { keepDays: 1 })).toContain('one day');
    expect(read(page, 'de', { keepDays: 1 })).toContain('nach einem Tag');
  });

  it('puts in how long the log is kept, or says who decides that', () => {
    expect(read(page, 'en', { logDays: 14 })).toContain('log are deleted after 14 days.');
    expect(read(page, 'de', { logDays: 14 })).toContain('Serverprotokoll werden nach 14 Tagen gelöscht.');
    expect(read(page, 'tr', { logDays: 14 })).toContain('kayıtlar 14 gün sonra silinir.');
    for (const logDays of [undefined, null]) {
      expect(read(page, 'en', { logDays })).toContain('for as long as the hosting company keeps logs');
      expect(read(page, 'de', { logDays })).toContain('wie das Hosting-Unternehmen Protokolle aufbewahrt');
      expect(read(page, 'tr', { logDays })).toContain('şirketinin günlükleri sakladığı süre boyunca');
    }
  });

  it('says what is remembered about a deleted call where calls are real', () => {
    for (const phoneService of SERVICES) {
      expect(read(page, 'en', { phoneService }).includes('When a call is deleted')).toBe(
        phoneService !== 'simulated',
      );
    }
  });

  it('does not promise to withhold what the law demands', () => {
    expect(read(page, 'en')).toContain(
      'nobody but those named on this page, unless the law obliges the publisher to.',
    );
    expect(read(page, 'de')).toContain('außer wenn ein Gesetz den Anbieter dazu verpflichtet.');
    expect(read(page, 'tr')).toContain('Kanun yayıncıyı buna mecbur tutmadıkça');
  });

  it('names a data protection officer only if there is one', () => {
    const publisher = { ...FACTS.publisher!, privacyOfficer: 'Erika Musterfrau, dpo@example.com' };
    expect(read(page, 'en', { publisher })).toContain('officer: Erika Musterfrau, dpo@example.com');
    expect(read(page, 'en')).not.toContain('officer');
  });

  it('explains the Turkish law where people in Türkiye can be called', () => {
    for (const language of LANGUAGES) {
      expect(read(page, language, { countries: ['+49', '+90'] })).toContain('6698');
      expect(read(page, language, { countries: ['+49'] })).not.toContain('6698');
    }
  });
});

describe('the privacy policy', () => {
  it('says who gets a letter only where Claude is set up, but always that it is stored', () => {
    expect(read('privacy', 'en')).toContain('For letters');
    const without = read('privacy', 'en', { letters: false });
    expect(without).not.toContain('For letters');
    // What was sent while Claude was there is still there.
    expect(without).toContain('Letters and documents.');
    expect(without).toContain('never sends the photo');
  });

  it('says where to find the number by which somebody’s data is found', () => {
    // The names in the app's settings.
    expect(read('privacy', 'en')).toContain('give your user number, so that your data can be found. The app shows it under Settings → Your data.');
    expect(read('privacy', 'de')).toContain('Die App zeigt sie unter Einstellungen → Ihre Daten.');
    expect(read('privacy', 'tr')).toContain('Uygulama bu numarayı Ayarlar → Verileriniz bölümünde gösterir.');
  });

  it('says when the server looks at an address, and what for', () => {
    expect(read('privacy', 'en')).toContain('each time you ask for a call or for something to be written');
    expect(read('privacy', 'de')).toContain('immer wenn Sie einen Anruf oder einen Text in Auftrag geben');
    expect(read('privacy', 'tr')).toContain('siz her arama ya da yazı istediğinizde');
  });

  it('knows that Apple and GitHub may learn something, too', () => {
    for (const language of ['en', 'de', 'tr'] as const) {
      const text = read('privacy', language);
      for (const name of ['TestFlight', 'GitHub, Inc.']) expect(text).toContain(name);
    }
  });

  it('says that Claude may write the report on a simulated call', () => {
    const text = read('privacy', 'en', { phoneService: 'simulated' });
    expect(text).toContain('Claude can also write the report on a simulated call.');
    expect(text).not.toContain('Before a call, Claude');
  });

  it('says that the permission in the app is the consent the law asks for, and how to take it back', () => {
    expect(read('privacy', 'en')).toContain('With this permission you expressly consent');
    expect(read('privacy', 'de')).toContain('Mit dieser Erlaubnis willigen Sie ausdrücklich ein');
    expect(read('privacy', 'tr')).toContain('açık rıza vermiş olursunuz');
    // The names in the app's settings.
    expect(read('privacy', 'en')).toContain('Settings → Your data → “Withdraw permission”');
    expect(read('privacy', 'de')).toContain('Einstellungen → Ihre Daten → „Erlaubnis widerrufen“');
    expect(read('privacy', 'tr')).toContain('Ayarlar → Verileriniz → “İzni geri al”');
  });

  it('says what stays after everything has been deleted, and who else may still have something', () => {
    const text = (facts: Partial<LegalFacts>) => read('privacy', 'en', facts);
    for (const facts of SERVERS) {
      expect(text(facts)).toContain('the server still has the random user number');
    }
    expect(text({})).toContain('The phone service and Anthropic delete what they have stored');
    expect(text({ phoneService: 'simulated' })).toContain('Anthropic deletes what it has stored');
    expect(text({ phoneService: 'simulated' })).not.toContain('The phone service and Anthropic');
  });

  it('names a legal basis for the web pages, too', () => {
    const pages = { de: 'Diese Webseiten', en: 'These web pages', tr: 'Bu web sayfaları' };
    for (const language of LANGUAGES) {
      const text = read('privacy', language);
      expect(text.slice(text.lastIndexOf(pages[language]))).toMatch(/6(\(1\)\(f\) GDPR| Abs\. 1 lit\. f DSGVO|\/1-f)/);
    }
  });

  it('shows the right to object by itself, with everything it covers', () => {
    for (const language of LANGUAGES) {
      expect(legalPage('privacy', language, FACTS)).toContain('<div class="box objection">');
    }
    // All that rests on Art. 6(1)(f).
    expect(read('privacy', 'en')).toContain(
      'This concerns the limits, the protection against misuse, the server’s log, the list of blocked numbers and these web pages.',
    );
  });
});

describe('what both pages say', () => {
  const both = ['privacy', 'called'] as const;

  it('is what becomes of the e-mails they ask for', () => {
    for (const page of both) {
      const text = read(page, 'en');
      expect(text).toContain('If you write to the publisher');
      expect(text).toContain('deleted within 12 months');
      expect(text).toContain('Art. 6(1)(c) GDPR');
      expect(text).not.toContain('Gmail');
      const publisher = { ...FACTS.publisher!, email: 'someone@gmail.com' };
      expect(read(page, 'en', { publisher })).toContain('The e-mail provider is Google (Gmail).');
      // A name like that anywhere else in the address says nothing.
      expect(read(page, 'en', { publisher: { ...publisher, email: 'gmail.com@example.org' } })).not.toContain('Gmail');
    }
    expect(read('called', 'de', { phoneService: 'simulated' })).toContain('Wenn Sie dem Anbieter schreiben');
  });

  it('is that what somebody puts on their list stays longer than the call', () => {
    expect(read('privacy', 'en', { keepDays: 14 })).toContain('stays until you delete it, but at most a year');
    expect(read('called', 'en', { keepDays: 14 })).toContain('A reminder for a certain day is deleted 14 days after that day.');
    expect(read('called', 'de', { keepDays: 14 })).toContain('zählt die Frist von 14 Tagen ab diesem Tag');
    expect(read('called', 'tr', { keepDays: 14 })).toContain('o günden 14 gün sonra silinir');
  });

  it('is that the number is remembered for a day, even if the call is deleted', () => {
    expect(read('privacy', 'en')).toContain('For 24 hours after a call, the server keeps the number in its memory');
    expect(read('called', 'en')).toContain('for 24 hours after a call, even if the call is deleted');
  });

  it('is on what Turkish law the data rests, and how it was collected', () => {
    const countries = ['+49', '+90'];
    // To somebody who was called, only the publisher's own interest counts there.
    expect(read('called', 'tr', { countries })).toContain('veri sorumlusu olan yayıncının bu hizmeti sunmadaki meşru menfaatidir (KVKK md. 5/2-f)');
    expect(read('privacy', 'tr', { countries })).toContain('sözleşmenin ifası (KVKK md. 5/2-c)');
    for (const page of both) {
      expect(read(page, 'tr', { countries })).toContain('elektronik ortamda toplanır');
      expect(read(page, 'tr', { countries: ['+49'] })).not.toContain('KVKK');
    }
  });
});

describe('the page for people who were called', () => {
  it('shows the right to object before everything else', () => {
    const titles = { de: 'Ihr Widerspruchsrecht', en: 'Your right to object', tr: 'İtiraz hakkınız' };
    for (const language of LANGUAGES) {
      for (const phoneService of SERVICES) {
        const html = main(legalPage('called', language, { ...FACTS, phoneService }));
        expect(html).toContain('<div class="box objection">');
        expect(html.match(/<h2>(.*?)<\/h2>/)?.[1]).toBe(titles[language]);
      }
    }
  });

  it('promises that saying it is enough only where this server holds the conversation', () => {
    const page = (phoneService: LegalFacts['phoneService']) => read('called', 'en', { phoneService });
    for (const phoneService of ['telnyx', 'twilio'] as const) {
      expect(page(phoneService)).toContain('Say so during the call: Yaver then ends it');
    }
    expect(page('retell')).not.toContain('Say so during the call');
    // To write an e-mail is enough everywhere.
    for (const phoneService of SERVICES) {
      expect(page(phoneService)).toMatch(/rite to privacy@example\.com and give your number/);
    }
  });

  it('quotes what is said at the start, word for word', () => {
    // TRANSCRIBED and RECORDED in prompt.ts.
    expect(read('called', 'de')).toContain('„Das Gespräch wird automatisch mitgeschrieben.“');
    expect(read('called', 'en')).toContain('“This conversation is being transcribed automatically.”');
    expect(read('called', 'tr')).toContain('“Bu görüşme otomatik olarak yazıya dökülüyor.”');
    const retell = { phoneService: 'retell' } as const;
    expect(read('called', 'de', retell)).toContain('„Das Gespräch wird aufgezeichnet.“');
    expect(read('called', 'en', retell)).toContain('“This call is being recorded.”');
    expect(read('called', 'tr', retell)).toContain('“Bu görüşme kaydediliyor.”');
  });

  it('says that the right to object is named before the goodbye, where the software does so', () => {
    // rightsLine in prompt.ts; a call through Retell goes without it.
    for (const phoneService of SERVICES) {
      const heard = phoneService === 'telnyx' || phoneService === 'twilio';
      const texts = LANGUAGES.map((language) => read('called', language, { phoneService }));
      expect(texts[0]!.includes('weist Yaver Sie auf Ihr Widerspruchsrecht hin')).toBe(heard);
      expect(texts[1]!.includes('Before it says goodbye, Yaver tells you')).toBe(heard);
      expect(texts[2]!.includes('Yaver, vedalaşmadan önce')).toBe(heard);
    }
  });

  it('says that Yaver cannot be called back, where a phone rings', () => {
    for (const phoneService of SERVICES) {
      const rings = phoneService !== 'simulated';
      const texts = LANGUAGES.map((language) => read('called', language, { phoneService }));
      expect(texts[0]!.includes('Zurückrufen können Sie Yaver nicht')).toBe(rings);
      expect(texts[1]!.includes('You cannot call Yaver back')).toBe(rings);
      expect(texts[2]!.includes('Yaver’i geri arayamazsınız')).toBe(rings);
    }
  });

  it('names what the log holds about them', () => {
    const digits = 'the first three and the last two characters of your number';
    for (const phoneService of SERVICES) {
      expect(read('called', 'en', { phoneService })).toContain(digits);
    }
  });

  it('names the sound recording among the data where one is made', () => {
    for (const phoneService of SERVICES) {
      expect(read('called', 'en', { phoneService }).includes('A sound recording of the call.')).toBe(
        phoneService === 'retell',
      );
    }
  });

  it('puts in the hours and the countries, and says nothing where there is no limit', () => {
    // clockAt in clock.ts goes by the number, not by where the phone is.
    expect(read('called', 'en')).toContain(
      'between 8:00 and 21:00, by the time in the country the number belongs to',
    );
    expect(read('called', 'de')).toContain('zwischen 8 und 21 Uhr');
    expect(read('called', 'tr')).toContain('8.00 ile 21.00 arasında');
    expect(read('called', 'en', { callingHours: null })).not.toMatch(/between \d/);

    const four = { countries: ['+49', '+90', '+44', '+1'] };
    expect(read('called', 'en', four)).toContain('+49, +90, +44 or +1');
    expect(read('called', 'de', four)).toContain('+49, +90, +44 oder +1');
    expect(read('called', 'tr', four)).toContain('+49, +90, +44 veya +1');
    expect(read('called', 'en', { countries: [] })).not.toContain('Only numbers');
  });

  it('tells of no call while calls are only simulated', () => {
    const text = read('called', 'en', { phoneService: 'simulated' });
    expect(text).toContain('no phone rings, and nobody is called');
    expect(text).not.toMatch(/When does Yaver call|What you hear on the phone|puts your number/);
  });
});
