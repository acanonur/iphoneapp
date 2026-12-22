import { describe, expect, it } from 'vitest';
import { inSteps, minutesIn, stepsFromText, stepsToText } from '../src/logic/steps';
import type { Step } from '../src/model/types';

describe('minutesIn', () => {
  const all = (cases: Record<string, number | undefined>) => {
    for (const [text, minutes] of Object.entries(cases)) expect(minutesIn(text), text).toBe(minutes);
  };

  it('reads minutes and hours in the three languages', () => {
    all({
      '35 dakika pişirin': 35,
      '180 °C’de 25 dk pişirin': 25,
      '2 saat dinlendirin': 120,
      '1 saatte pişer': 60,
      'Bake for 40 minutes': 40,
      'Leave to rest for 2 hrs.': 120,
      'a 10-minute rest': 10,
      '20 Min. backen': 20,
      '2 Std. kalt stellen': 120,
    });
  });

  it('adds hours and minutes', () => {
    all({
      '1 saat 30 dakika pişirin': 90,
      '1 hour and 15 minutes': 75,
      '1 Stunde und 20 Minuten': 80,
      '1:30 Std.': 90,
      '1h30': 90,
      '1 hour 2 eggs': 60,
    });
  });

  it('reads halves, quarters and numbers in words', () => {
    all({
      'yarım saat': 30,
      '1 buçuk saat': 90,
      'bir buçuk saat': 90,
      '1,5 saat': 90,
      '1.5 saat': 90,
      'çeyrek saat': 15,
      'on beş dakika': 15,
      'half an hour': 30,
      'an hour and a half': 90,
      'one and a half hours': 90,
      '1 1/2 hours': 90,
      '1½ hours': 90,
      'a quarter of an hour': 15,
      'twenty-five minutes': 25,
      'for a minute': 1,
      'eine halbe Stunde': 30,
      'anderthalb Stunden': 90,
      'eine Viertelstunde': 15,
      'eine Dreiviertelstunde': 45,
      'fünfundvierzig Minuten': 45,
    });
  });

  it('takes the lower end of a range, so that nothing burns', () => {
    all({ '10-15 dakika': 10, '45–60 Minuten': 45, '10 to 12 minutes': 10, '10 ila 15 dakika': 10, '1-2 saat': 60 });
  });

  it('takes the first wait of several, and skips seconds', () => {
    all({
      '5 dakika kavurun, 40 dakika pişirin': 5,
      '30 saniye çevirin, 10 dakika pişirin': 10,
      '30 seconds': undefined,
    });
  });

  it('is not misled by how often or how soon', () => {
    all({
      '5 dakikada bir karıştırın': undefined,
      '5 dakikada bir karıştırarak 25 dakika pişirin': 25,
      'every 5 minutes': undefined,
      'Alle 10 Minuten wenden, insgesamt 40 Minuten braten': 40,
      'Serve within an hour': undefined,
      'Bir saat içinde servis edin': undefined,
    });
  });

  it('needs a number in front of the word, and stops at a day', () => {
    all({
      'Saat yönünde karıştırın': undefined,
      'dakikalarca yoğurun': undefined,
      '12 saat': 720,
      '48 saat': undefined,
    });
  });
});

describe('stepsFromText', () => {
  const kept: Step[] = [
    { text: { en: 'Boil the pasta.', tr: 'Makarnayı haşlayın.', de: 'Die Nudeln kochen.' }, timerMinutes: 9 },
    { text: 'Fry the onion for 5 minutes.' },
  ];

  it('keeps the timer of a line that was not touched, and also its absence', () => {
    expect(stepsFromText(stepsToText(kept, 'de'), kept, 'de')).toEqual([
      { text: 'Die Nudeln kochen.', timerMinutes: 9 },
      { text: 'Fry the onion for 5 minutes.' },
    ]);
  });

  it('gives a new line a timer', () => {
    expect(stepsFromText('Fry the onion for 6 minutes.', kept, 'en')).toEqual([
      { text: 'Fry the onion for 6 minutes.', timerMinutes: 6 },
    ]);
  });

  it('drops numbers and dashes in front, but no amounts', () => {
    const lines = ['1. Mix.', '2) Bake.', '- Cool.', '•Serve.', '1.5 saat bekletin.', '-18 °C’de dondurun.', '', '3.'];
    expect(stepsFromText(lines.join('\n'), [], 'en').map((step) => step.text)).toEqual([
      'Mix.',
      'Bake.',
      'Cool.',
      'Serve.',
      '1.5 saat bekletin.',
      '-18 °C’de dondurun.',
    ]);
  });
});

describe('inSteps', () => {
  it('cuts a method written as one block into parts with one time each', () => {
    const block =
      'Den Ofen auf 180 °C vorheizen. Butter und Zucker ca. 5 Min. schaumig rühren, z. B. mit dem Handrührgerät. Eier einzeln zugeben. 250 g Mehl und Backpulver sieben und unterheben. In der Form 45 Minuten backen. Auskühlen lassen.';
    expect(inSteps([block])).toEqual([
      'Den Ofen auf 180 °C vorheizen. Butter und Zucker ca. 5 Min. schaumig rühren, z. B. mit dem Handrührgerät.',
      'Eier einzeln zugeben. 250 g Mehl und Backpulver sieben und unterheben. In der Form 45 Minuten backen. Auskühlen lassen.',
    ]);
  });

  it('knows Turkish capitals, and keeps a number with its sentence', () => {
    const block =
      '1. İrmiği orta ateşte tereyağıyla birlikte rengi güzelce dönene kadar sürekli karıştırarak kavurun. 2. Şekeri ve ılık sütü azar azar ekleyip suyunu tamamen çekene kadar kısık ateşte pişirin. 3. Ilık olarak kâselere paylaştırın, üzerine tarçın serpip servis edin.';
    expect(inSteps([block]).map((step) => step.slice(0, 9))).toEqual(['1. İrmiği', '2. Şekeri', '3. Ilık o']);
  });

  it('cuts a paragraph that fills the screen, also between other steps', () => {
    const sentence = 'Stir the onions slowly until they turn soft and golden all over. ';
    const parts = inSteps(['Peel the onions.', sentence.repeat(8).trim(), 'Serve.']);
    expect(parts).toHaveLength(6);
    expect(parts.join(' ')).toBe(`Peel the onions. ${sentence.repeat(8)}Serve.`);
  });

  it('leaves alone what is short, or already in steps', () => {
    const drink = 'Shake everything with ice. Strain into a glass. Garnish with mint.';
    expect(inSteps([drink])).toEqual([drink]);
    const steps = ['Soak the beans overnight. Drain them. Rinse them well.', 'Boil them. Salt them.'];
    expect(inSteps(steps)).toEqual(steps);
    expect(inSteps([])).toEqual([]);
  });
});
