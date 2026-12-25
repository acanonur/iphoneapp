import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Declined } from '../src/relay/conversation.js';
import { goodbyeAt, isFarewell } from '../src/relay/goodbyes.js';
import { OPENINGS, telephone } from './line.js';

/**
 * What happens on real telephone lines and in no example: menus, waiting
 * loops, coughs, televisions, corrections after the goodbye. Each of these
 * went wrong once.
 */

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const OPENING = OPENINGS.de;
const WHY = 'Ich möchte einen Termin zur Kontrolle vereinbaren.';
const GOODBYE = '[end] Dann bis Dienstag um zehn. Vielen Dank, auf Wiederhören!';

/** They have said hello, and know who is calling and why. */
async function greeted(...[answers, options]: Parameters<typeof telephone>) {
  const line = telephone([WHY, ...answers], options);
  await line.wait(500);
  await line.says('Praxis Müller, guten Tag.');
  await line.voiceTurn();
  expect(line.voice()).toBe(`${OPENING} ${WHY}`);
  return line;
}

describe('machines in front of people', () => {
  it('tells a menu nothing, and the person behind it who is calling', async () => {
    const line = telephone(['[keys 1]', '[silent]', WHY]);
    await line.wait(400);
    await line.says('Willkommen bei der Praxis Müller. Für Termine drücken Sie die Eins.');
    await line.wait(4_000);
    await line.says('Sie werden verbunden.');
    await line.wait(6_000);
    expect(line.heard.filter((sound) => sound.who !== 'other').map((sound) => sound.text)).toEqual(['1']);
    await line.says('Praxis Müller, Schmidt am Apparat.');
    await line.voiceTurn();
    expect(line.voice()).toBe(`${OPENING} ${WHY}`);
  });

  it('tells the person, too, when the menu has heard it already', async () => {
    // Claude takes its time to say that it is a menu, and a key it wants.
    const line = telephone([{ after: 1_800, text: '[keys 1]' }, WHY]);
    await line.wait(400);
    await line.says('Praxis Müller. Für Termine drücken Sie die Eins.');
    await line.voiceTurn();
    expect(line.voice()).toBe(OPENING);
    const since = line.seconds();
    await line.wait(5_000);
    await line.says('Anmeldung, Schmidt, guten Tag.');
    await line.voiceTurn();
    expect(line.voice(since)).toBe(`${OPENING} ${WHY}`);
  });

  it.each([20, 45, 65])('waits while it rings for %d seconds behind the menu', async (seconds) => {
    const line = telephone(['[keys 1]', ...Array<string>(Math.floor(seconds / 11)).fill('[silent]'), WHY]);
    await line.says('Für Termine drücken Sie die Eins.');
    await line.wait(seconds * 1_000);
    expect(line.voice()).toBe('');
    expect(line.claude.told(-1)).toContain('It may be ringing');
    await line.says('Anmeldung, Schmidt, guten Tag.');
    await line.voiceTurn();
    expect(line.voice()).toBe(`${OPENING} ${WHY}`);
  });

  it('gives up when nobody comes after the menu', async () => {
    const line = telephone(['[keys 1]']);
    await line.says('Für Termine drücken Sie die Eins.');
    expect(await line.untilOver()).toBeLessThan(120);
    expect(line.end).toMatchObject({ reason: 'silence' });
  });

  it.each(['[silent].', '[wait] …', '[keys 1].'])('takes no full stop for a word: %s', async (answer) => {
    const line = telephone([answer, WHY]);
    await line.says('Willkommen in der Praxis Müller. Bitte warten Sie.');
    await line.wait(5_000);
    expect(line.voice()).toBe('');
    await line.says('Schmidt, guten Tag.');
    await line.voiceTurn();
    expect(line.voice()).toBe(`${OPENING} ${WHY}`);
  });

  it('says the opening once when Claude takes its time to ask for it', async () => {
    for (const after of [600, 1_500, 2_500]) {
      const line = telephone([{ after, text: `[opening] ${WHY}` }]);
      await line.says('Herzlich willkommen in der Praxis Müller. Praxis Müller, Schmidt am Apparat.');
      await line.voiceTurn();
      expect(line.voice()).toBe(`${OPENING} ${WHY}`);
    }
  });

  it('goes on waiting through an announcement, and through its own question', async () => {
    const line = await greeted(['[wait] Natürlich, gern.', '[silent]', 'Hallo, sind Sie noch da?']);
    await line.says('Bleiben Sie bitte dran, ich verbinde Sie.');
    await line.voiceTurn();
    await line.wait(20_000);
    await line.says('Wussten Sie schon, dass Sie Termine auch auf unserer Internetseite buchen können?');
    const since = line.seconds();
    expect((await line.untilOver()) - since).toBeGreaterThan(330);
  });

  it.each([
    [1_500, 1_000],
    [2_000, 400],
    [10_000, 500],
  ])('speaks although a radio is on where somebody has picked up: %d ms of sound, %d ms of silence', async (sound, pause) => {
    const silent = telephone([WHY]);
    while (!silent.voice() && silent.seconds() < 60) {
      await silent.noise(sound);
      await silent.wait(pause);
    }
    expect(silent.voice()).toContain('Hier spricht ein KI-Assistent');
    // As long as a sentence may take, and what is being said when it is over.
    expect(silent.heard[0]!.at).toBeLessThan(17);

    const polite = telephone([WHY]);
    await polite.says('Praxis Müller, guten Tag.');
    const since = polite.seconds();
    while (!polite.voice() && polite.seconds() < 60) {
      await polite.noise(sound);
      await polite.wait(pause);
    }
    expect(polite.heard.find((heard) => heard.who === 'voice')!.at - since).toBeLessThan(7);
  });

  it('waits for somebody who can be heard looking something up', async () => {
    const line = await greeted(['[silent]', '[silent]', '[silent]', '[silent]', '[silent]', '[silent]', '[silent]', 'Das passt.']);
    await line.says('Da muss ich einmal nachsehen.');
    for (let since = line.seconds(); line.seconds() - since < 75; ) {
      await line.noise(700);
      await line.wait(6_000);
    }
    expect(line.claude.told(-1)).toContain('But there are sounds');
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    expect(line.voice()).toMatch(/Das passt\.$/);
  });

  it.each([
    ['a television', 4_000, 1_000, 210],
    ['a fax', 3_000, 3_000, 170],
    ['a tone that does not stop', 60_000, 100, 210],
  ])('does not take %s for somebody who answers', async (_what, sound, pause, atMost) => {
    const line = await greeted([]);
    const since = line.seconds();
    while (!line.end && line.seconds() < 590) {
      await line.noise(sound);
      await line.wait(pause);
    }
    expect(line.end).toMatchObject({ reason: 'silence' });
    expect(line.end!.at - since).toBeLessThan(atMost);
  });
});

describe('somebody speaks into the voice', () => {
  const LONG = 'Dienstag um zehn passt sehr gut. Muss Herr Yılmaz etwas mitbringen, zum Beispiel seine Karte?';

  it('takes up its sentence again soon after a cough', async () => {
    const line = await greeted([LONG, 'Muss Herr Yılmaz etwas mitbringen?']);
    await line.says('Dienstag um zehn wäre frei.');
    await line.wait(2_500);
    await line.noise(300);
    const since = line.seconds();
    await line.wait(5_000);
    expect(line.voice(since)).toBe('Muss Herr Yılmaz etwas mitbringen?');
    expect(line.shown.at(-1)).toMatch(/^we: Dienstag um .*… Muss Herr Yılmaz etwas mitbringen\?$/);
  });

  it('answers at once when the words are there before the report that it was interrupted', async () => {
    const line = await greeted([LONG, 'Yılmaz, mit Y am Anfang.']);
    await line.says('Dienstag um zehn wäre frei.');
    await line.wait(2_500);
    await line.saysFasterThanReported('Wie war der Name?');
    await line.wait(1_500);
    expect(line.claude.told(-1)).toContain('<heard>Wie war der Name?</heard>');
    expect(line.voice()).toContain('Yılmaz, mit Y am Anfang.');
  });

  it('still hangs up when the cough comes into its own last words', async () => {
    const line = await greeted([new Error('overloaded'), new Error('overloaded')]);
    await line.says('Einen Moment.');
    await line.wait(2_300);
    line.hear({ type: 'interrupt', said: 'Einen kleinen' });
    expect((await line.untilOver()) - line.seconds()).toBeLessThan(10);
  });

  it('says its own goodbye once more when it was lost in a cough', async () => {
    const trouble = 'ich habe gerade ein technisches Problem und muss das Gespräch leider beenden. Auf Wiederhören!';
    const notice = 'Widersprechen können Sie unter yaver.example.com.';
    const line = await greeted([new Error('overloaded'), new Error('overloaded')], { notice });
    await line.says('Dienstag um zehn wäre frei.');
    while (!line.voice().includes('Einen kleinen Moment')) await line.wait(50);
    await line.wait(1_000);
    const since = line.seconds();
    await line.noise(300);
    await line.untilOver();
    expect(line.voice(since)).toBe(`Es tut mir leid, ${trouble.replace('Auf Wied', `${notice} Auf Wied`)}`);
    expect(line.end).toMatchObject({ reason: 'technical' });

    // The time limit comes while Claude's sentence is being said.
    const long = 'Dienstag um zehn passt sehr gut, und Herr Yılmaz bringt seine Karte und die Überweisung mit. '.repeat(3);
    const late = await greeted([long, 'Gut.'], { maxSeconds: 40 });
    while (late.seconds() < 20) await late.wait(100);
    await late.says('Dienstag um zehn wäre frei.');
    while (late.seconds() < 27) await late.wait(100);
    const cough = late.seconds();
    await late.noise(300);
    await late.untilOver();
    expect(late.voice(cough)).toBe('Leider muss ich das Gespräch jetzt beenden. Vielen Dank für Ihre Zeit. Auf Wiederhören!');
    expect(late.end).toMatchObject({ reason: 'time' });
  });

  it('shows only what was spoken when they hang up', async () => {
    const early = telephone([WHY]);
    await early.says('Ja?');
    while (!early.voice().includes('Hier spricht')) await early.wait(50);
    early.conversation.stop();
    expect(early.shown).toEqual(['they: Ja?', 'we: Guten Tag! …']);

    const before = await greeted(['Dienstag um zehn also. Vielen Dank.']);
    await before.says('Dienstag um zehn wäre frei.');
    await before.wait(750);
    before.conversation.stop();
    expect(before.shown.at(-1)).toBe('they: Dienstag um zehn wäre frei.');

    // Where the line does not say what has been spoken, the clock does.
    const byClock = await greeted(['Das passt. Wir sind bei der Musterkasse versichert und waren schon einmal da.']);
    byClock.hear = () => {};
    await byClock.says('Dienstag um zehn wäre frei.');
    await byClock.wait(4_000);
    byClock.conversation.stop();
    expect(byClock.shown.at(-1)).toMatch(/^we: Das passt\. Wir .* …$/);
  });
});

describe('after the goodbye', () => {
  it.each([
    'Nein, Dienstag geht doch nicht.',
    'Entschuldigung, ich meinte Mittwoch.',
    'Mittwoch!',
    'Wie war Ihr Name',
    'Ihren Namen brauche ich noch.',
    'Halt, das war falsch.',
    'Ja, und noch',
    'Ich widerspreche der Speicherung.',
  ])('answers "%s"', async (words) => {
    const line = await greeted([GOODBYE, 'Ich höre.']);
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    await line.wait(300);
    await line.says(words);
    await line.voiceTurn(4_000);
    expect(line.end).toBeNull();
    expect(line.voice()).toContain('Ich höre.');
  });

  it.each(['Auf Wiederhören.', 'Ja, danke, tschüss!', 'Bis Dienstag, schönen Tag noch.', 'Gern.'])(
    'hangs up after "%s", and asks nobody',
    async (words) => {
      const line = await greeted([GOODBYE]);
      await line.says('Dienstag um zehn wäre frei.');
      await line.voiceTurn();
      await line.wait(300);
      await line.says(words);
      const since = line.seconds();
      expect((await line.untilOver()) - since).toBeLessThan(1);
      expect(line.claude.asked).toHaveLength(2);
    },
  );

  it.each(['[silent]', '[end]'])('hangs up when Claude has nothing to say to a goodbye with a name: %s', async (nothing) => {
    const line = await greeted([GOODBYE, nothing]);
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    await line.says('Tschüss, Frau Kaya!');
    const since = line.seconds();
    expect((await line.untilOver()) - since).toBeLessThan(2.5);
    expect(line.voice().match(/Wiederhören/g)).toHaveLength(1);
  });

  it.each([
    ['de', 'Ja, ich bin noch da.'],
    ['de', 'Danke.'],
    ['tr', 'Buradayım, bakıyorum.'],
  ] as const)('goes on when somebody answers "I cannot hear you" after all: %s, "%s"', async (language, words) => {
    const line = telephone([WHY, '[silent]', '[silent]', 'Schön.'], { language });
    await line.says('Praxis Müller.');
    await line.voiceTurn();
    while (!/höre|duyamıyorum/.test(line.voice()) && line.seconds() < 80) await line.wait(100);
    await line.voiceTurn();
    await line.says(words);
    await line.voiceTurn(4_000);
    expect(line.voice()).toMatch(/Schön\.$/);
    expect(line.end).toBeNull();
  });

  it('hears people out where only whole sentences arrive', async () => {
    const why = 'Kontrol için randevu almak istiyorum.';
    const wants = 'Bir dakika lütfen, hastanın adını, soyadını, doğum tarihini ve telefon numarasını da almam gerekiyor.';
    for (const pause of [-900, 600]) {
      const line = telephone([why, '[end] Salı saat onda görüşmek üzere. Teşekkür ederim, iyi günler!', 'Tabii.'], {
        language: 'tr',
        sentencesOnly: true,
        writtenAfterMs: 900,
      });
      await line.says('Klinik, buyurun.');
      await line.voiceTurn();
      await line.says('Salı saat on uygun.');
      while (!line.voice().includes('iyi günler!')) await line.wait(50);
      await line.wait('Teşekkür ederim, iyi günler!'.length * 62 + pause);
      await line.says(wants);
      await line.voiceTurn(5_000);
      expect(line.voice()).toMatch(/Tabii\.$/);
    }
  });
});

describe('Claude has trouble', () => {
  it('finishes a sentence that broke off', async () => {
    const line = await greeted([
      { text: 'Dienstag um zehn passt gut, und der Name ist', breaks: true },
      'Der Name ist Yılmaz.',
    ]);
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    const since = line.seconds();
    await line.voiceTurn();
    expect(line.seconds() - since).toBeLessThan(4);
    expect(line.voice()).toMatch(/und der Name Der Name ist Yılmaz\.$/);
    expect(line.claude.told(-1)).toContain('broke off');
  });

  it('does not begin half sentences without end', async () => {
    const half = { text: 'Dienstag um zehn passt', breaks: true };
    const line = await greeted([half, half, half]);
    await line.says('Dienstag um zehn wäre frei.');
    await line.untilOver();
    expect(line.end).toMatchObject({ reason: 'technical' });
    expect(line.claude.asked).toHaveLength(3);
  });

  it('knows what they do not want, even if the apology breaks off', async () => {
    const line = await greeted([{ text: '[never] Bitte entschuldigen Sie die', breaks: true }]);
    await line.says('Rufen Sie hier nie wieder an!');
    await line.voiceTurn();
    await line.untilOver();
    expect(line.end).toMatchObject({ reason: 'done', objected: true });
    expect(line.voice()).toMatch(/Bitte entschuldigen Sie Auf Wiederhören!$/);
  });

  it('knows it at once, whatever becomes of the call', async () => {
    const told: number[] = [];
    const line = await greeted(['[never] Bitte entschuldigen Sie die Störung. Auf Wiederhören!'], {
      onObjection: () => told.push(line.seconds()),
    });
    await line.says('Rufen Sie hier nie wieder an!');
    await line.wait(1_000);
    expect(told).toHaveLength(1);
    await line.untilOver();
    expect(told).toHaveLength(1);
    expect(line.end!.at - told[0]!).toBeGreaterThan(2);
  });

  it('says goodbye when Claude broke off while saying it', async () => {
    const notice = 'Widersprechen können Sie unter yaver.example.com.';
    const line = await greeted([{ text: '[end] Dann bis Dienstag um zehn. Vielen Dank, auf', breaks: true }], { notice });
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    await line.untilOver();
    expect(line.voice()).toMatch(new RegExp(`Dann bis Dienstag um zehn\\. ${notice} Auf Wiederhören!$`));
    expect(line.end).toMatchObject({ reason: 'done' });
  });

  it('knows it, too, when they hang up into the apology', async () => {
    const line = await greeted(['[never] Bitte entschuldigen Sie die Störung. Auf Wiederhören!']);
    await line.says('Rufen Sie hier nie wieder an!');
    await line.wait(1_200);
    line.conversation.stop();
    expect(await line.conversation.objectedAtLast(new AbortController().signal)).toBe(true);
  });

  it('can be asked again what the last words meant', async () => {
    const line = await greeted([new Declined('no'), new Error('overloaded'), '[never]']);
    await line.says('Rufen Sie hier nie wieder an!');
    await line.untilOver();
    expect(line.end).toMatchObject({ reason: 'technical', objected: false });
    const ask = () => {
      const answer = line.conversation.objectedAtLast(new AbortController().signal);
      const settled = answer.then(String, (error: Error) => error.message);
      return line.wait(2_000).then(() => settled);
    };
    expect(await ask()).toBe('overloaded');
    expect(await ask()).toBe('true');
    expect(line.claude.told(-1)).toContain('The call is over');
    expect(line.claude.asked.at(-1)!.map((turn) => turn.text).join()).toContain('Rufen Sie hier nie wieder an!');
  });

  it('hangs up on nobody without a word', async () => {
    const line = telephone(['[end]']);
    await line.says('Falsch verbunden, wer ist da?');
    await line.untilOver();
    expect(line.voice()).toBe(`${OPENING} Auf Wiederhören!`);
  });

  it('ends an answer that is too long with a whole sentence', async () => {
    const line = await greeted([`${'Das ist ein Satz, der nicht viel sagt. '.repeat(60)}`]);
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    expect(line.voice()).toMatch(/viel sagt\.$/);
    expect(line.voice().length).toBeLessThan(1_500);
  });
});

describe('the last minute', () => {
  it('leaves them time to answer a question that has just been asked', async () => {
    const line = await greeted(['[wait] Gern.', 'Ginge es auch am Donnerstag um vierzehn Uhr?', GOODBYE], {
      maxSeconds: 130,
    });
    await line.says('Einen Moment bitte.');
    while (line.seconds() < 63) await line.wait(100);
    await line.says('Dienstag um zehn wäre frei.');
    await line.voiceTurn();
    await line.wait(4_000);
    expect(line.voice()).toMatch(/vierzehn Uhr\?$/);
    await line.says('Ja, das geht.');
    await line.voiceTurn();
    expect(line.claude.told(-1)).toMatch(/Ja, das geht.*One minute is left/s);
    expect(line.end ?? line.voice()).toMatch(/auf Wiederhören!$/);
  });
});

describe('what a goodbye is', () => {
  it.each([
    'Auf Wiederhören!',
    'Ja, gut, danke Ihnen auch. Schönen Tag noch, tschüß.',
    'Bis zum nächsten Mal!',
    'Bis nächste Woche, tschau.',
    'İyi günler.',
    'İyi günler efendim.',
    'Geçmiş olsun, iyi günler.',
    'Gute Besserung!',
    'Rica ederim, iyi çalışmalar!',
    'Tamamdır, teşekkür ederiz, görüşürüz.',
    'IYI GUNLER',
    'You’re welcome. Have a nice day, bye bye!',
    'See you on Tuesday.',
  ])('is one: %s', (words) => {
    expect(isFarewell(words)).toBe(true);
  });

  it.each([
    'Dienstag.',
    'Danke, und',
    'Gut, dann noch eine Frage',
    'Tschüss?',
    'Efendim',
    'Pardon, salı günü doluymuş.',
    'Bekler misiniz, bir bakayım.',
    'Bir dakikanızı rica edeceğim.',
    'Sorry, Tuesday is already taken.',
    'Nein.',
    'Um 10 Uhr 30.',
  ])('is none: %s', (words) => {
    expect(isFarewell(words)).toBe(false);
  });

  it.each([
    ['Gut, Dienstag um zehn. Vielen Dank. Auf Wiederhören!', '', 'Auf Wiederhören!'],
    ['Vielen Dank. Einen angenehmen Tag. Auf Wiederhören!', '', 'Einen angenehmen Tag. Auf Wiederhören!'],
    ['Teşekkür ederim. Kolay gelsin. İyi günler!', '', 'Kolay gelsin. İyi günler!'],
    ['Thank you. Have a great day. Goodbye!', '', 'Have a great day. Goodbye!'],
    // A sentence that has begun is finished first — also one with an abbreviation in it.
    ['Müller um zehn. Auf Wiederhören!', 'Also bei Dr.', 'Auf Wiederhören!'],
    ['bei Dr. Müller. Auf Wiederhören!', 'Also Dienstag', 'Auf Wiederhören!'],
    ['Auf Wiederhören!', 'Also am 10.', 'Auf Wiederhören!'],
  ])('begins where it begins: "%s" after "%s"', (words, said, goodbye) => {
    expect(words.slice(goodbyeAt(words, said)).trim()).toBe(goodbye);
  });
});
