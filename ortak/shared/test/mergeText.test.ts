import { describe, expect, it } from 'vitest';
import { commonText, followPlace, mergeText, mergeValue } from '../src/mergeText.js';

const lines = (...text: string[]): string => text.join('\n');

describe('two people writing in one note', () => {
  it('leaves alone what only one of them has changed', () => {
    expect(mergeText('a\nb', 'a\nb', 'a\nc')).toBe('a\nc');
    expect(mergeText('a\nb', 'a\nc', 'a\nb')).toBe('a\nc');
    expect(mergeText('a', 'b', 'b')).toBe('b');
  });

  it('keeps the lines of both', () => {
    const base = 'Packing';
    const ada = lines('Packing', 'Tent', 'Sun cream');
    const deniz = lines('Packing', 'Passports', 'Medicine for Mia');
    expect(mergeText(base, ada, deniz)).toBe(lines('Packing', 'Passports', 'Medicine for Mia', 'Tent', 'Sun cream'));
  });

  it('works on an empty note', () => {
    expect(mergeText('', 'Tent\nHats', 'Passports')).toBe(lines('Passports', 'Tent', 'Hats'));
    expect(mergeText('', '', 'Passports')).toBe('Passports');
  });

  it('makes changes in different places where each of them belongs', () => {
    const base = lines('Monday', 'call plumber', '', 'Tuesday', 'bins');
    const ours = lines('Monday', 'call plumber at 9', '', 'Tuesday', 'bins');
    const theirs = lines('Monday', 'call plumber', '', 'Tuesday', 'bins', 'dentist');
    const both = lines('Monday', 'call plumber at 9', '', 'Tuesday', 'bins', 'dentist');
    expect(mergeText(base, ours, theirs)).toBe(both);
    expect(mergeText(base, theirs, ours)).toBe(both);
  });

  it('goes on with a line that somebody has added another one behind', () => {
    // Ada types "Sun cream" while what Deniz writes keeps arriving.
    expect(mergeText('Sun c', 'Sun cream', 'Sun c\nPassp')).toBe('Sun cream\nPassp');
    expect(mergeText('Sun cream\nPassp', 'Sun cream\nPassports', 'Sun cream\nHats\nPassp')).toBe(
      lines('Sun cream', 'Hats', 'Passports'),
    );
    expect(mergeText('Sun cream', 'Sun cream\n', 'Sun cream\nPassp')).toBe(lines('Sun cream', 'Passp', ''));
  });

  it('keeps both versions of a line that both have changed', () => {
    expect(mergeText('Milk\nEggs', 'Milk, 2 l\nEggs', 'Oat milk\nEggs')).toBe(lines('Oat milk', 'Milk, 2 l', 'Eggs'));
  });

  it('takes out what one of them has deleted, unless the other has changed it', () => {
    expect(mergeText('a\nb\nc', 'a\nc', 'a\nb\nc\nd')).toBe('a\nc\nd');
    expect(mergeText('a\nb\nc', 'a\nc', 'a\nB\nc')).toBe('a\nB\nc');
    expect(mergeText('a\nb\nc', '', 'a\nb\nc\nd')).toBe('\nd');
  });

  it('has a line once that both have added', () => {
    expect(mergeText('', 'Milk\nBread', 'Milk\nEggs')).toBe(lines('Milk', 'Eggs', 'Bread'));
    expect(mergeText('a', 'a\n\nMilk', 'a\n\nMilk\nEggs')).toBe(lines('a', '', 'Milk', 'Eggs'));
    expect(mergeText('a', 'a\nTent\nMilk\nHats', 'a\nMilk')).toBe(lines('a', 'Tent', 'Milk', 'Hats'));
  });

  it('leaves the same things on both of two lists', () => {
    const ada = lines('Friday at 8', 'Ada:', 'Socks', 'Toothbrush', 'Charger');
    const deniz = lines('Friday at 8', 'Deniz:', 'Socks', 'Toothbrush', 'Razor');
    expect(mergeText('Friday at 8', deniz, ada)).toBe(
      lines('Friday at 8', 'Ada:', 'Socks', 'Toothbrush', 'Charger', 'Deniz:', 'Socks', 'Toothbrush', 'Razor'),
    );
  });

  it('lets whoever wrote the line above go on right below it', () => {
    const base = lines('Friday at 8', 'Ada:');
    const ada = lines(base, 'Socks');
    const deniz = lines(base, '', 'Deniz:');
    const isAdas = (line: string): boolean => line === 'Ada:';
    expect(mergeText(base, ada, deniz, isAdas)).toBe(lines(base, 'Socks', '', 'Deniz:'));
    expect(mergeText(base, deniz, ada, () => false)).toBe(lines(base, 'Socks', '', 'Deniz:'));
    // Also if there was an empty one already, and both have begun in that.
    expect(mergeText(`${base}\n`, ada, lines(base, 'Deniz:'), isAdas)).toBe(lines(base, 'Socks', 'Deniz:'));
  });

  it('loses nothing that was written, whatever was done to the note', () => {
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * below);
    };
    let written = 0;
    const edited = (text: string, who: string): string => {
      const result = text.split('\n');
      for (let edits = random(5); edits >= 0; edits--) {
        const at = random(result.length + 1);
        if (random(3) === 0) result.splice(at, 1 + random(3));
        else result.splice(at, random(2), ...Array.from({ length: 1 + random(3) }, () => (random(5) ? `${who}${written++}` : '')));
      }
      return result.join('\n');
    };

    for (let round = 0; round < 3000; round++) {
      const base = Array.from({ length: random(9) }, (_, i) => (random(4) ? `base${i}` : '')).join('\n');
      const ada = edited(base, 'ada');
      const deniz = edited(base, 'deniz');
      const merged = mergeText(base, ada, deniz).split('\n');
      const of = (text: string): string[] => text.split('\n').filter(Boolean);

      const kept = of(base).filter((line) => of(ada).includes(line) && of(deniz).includes(line));
      const added = [...of(ada), ...of(deniz)].filter((line) => !of(base).includes(line));
      expect(merged.filter(Boolean).sort()).toEqual([...kept, ...added].sort());
      // Each of them finds their own lines in the order they wrote them in.
      for (const text of [ada, deniz]) {
        const theirs = of(text).filter((line) => merged.includes(line));
        expect(merged.filter((line) => theirs.includes(line))).toEqual(theirs);
      }
    }
  });

  it('can put two versions together without knowing what they were made from', () => {
    const together = (ours: string, theirs: string): string => mergeText(commonText(ours, theirs), ours, theirs);
    const ada = lines('Friday at 8', 'Tent', 'Sun cream', '', 'Water the plants');
    const deniz = lines('Friday at 8', 'Tent', 'Passports', '', 'Water the plants', 'Bins');
    expect(together(ada, deniz)).toBe(
      lines('Friday at 8', 'Tent', 'Passports', 'Sun cream', '', 'Water the plants', 'Bins'),
    );
    expect(together(ada, ada)).toBe(ada);
    expect(together('', deniz)).toBe(deniz);
    expect(together('Hats', 'Tent')).toBe(lines('Tent', 'Hats'));
  });

  it('does not take long over a very long note', () => {
    const base = Array.from({ length: 12_000 }, (_, i) => `line ${i}`);
    const all = (change: (line: string, i: number) => string): string => base.map(change).join('\n');
    const before = Date.now();
    const merged = mergeText(base.join('\n'), all((line, i) => (i % 2 ? line : `${line}!`)), `${base.join('\n')}\nlast`);
    expect(Date.now() - before).toBeLessThan(1000);
    expect(merged.endsWith('line 11999\nlast')).toBe(true);
  });

  it('has one title, and what else there is only one of', () => {
    expect(mergeValue('Plumber', 'Plumber', 'Plumber 0171')).toBe('Plumber 0171');
    expect(mergeValue('Plumber', 'Mr Smith', 'Plumber')).toBe('Mr Smith');
    expect(mergeValue('Plumber', 'Mr Smith', 'Plumber 0171')).toBe('Mr Smith');
    expect(mergeValue<string[]>([], [], ['home'])).toEqual(['home']);
  });
});

describe('the cursor', () => {
  /** `|` marks the place. */
  const follow = (before: string, after: string): string => {
    const position = before.indexOf('|');
    const place = followPlace(before.replace('|', ''), after, position);
    return `${after.slice(0, place)}|${after.slice(place)}`;
  };

  it('stays in the line it was in', () => {
    expect(follow('Tent\nSun cr|eam', 'Passports\nTent\nSun cream\nHats')).toBe('Passports\nTent\nSun cr|eam\nHats');
    expect(follow('Tent|', 'Tent\nPassports')).toBe('Tent|\nPassports');
    expect(follow('|Tent', 'Passports\nTent')).toBe('Passports\n|Tent');
    expect(follow('Tent\n|', 'Tent\nPassports\n')).toBe('Tent\nPassports\n|');
    expect(follow('a\nb\nc|', 'c')).toBe('c|');
  });

  it('stays in front of what it was in front of when somebody writes in the same line', () => {
    expect(follow('Tent|', 'Tent, for two')).toBe('Tent, for two|');
    expect(follow('Tent, t|wo', 'Big tent, two')).toBe('Big tent, t|wo');
    expect(follow('Milk\nSun cr|eam\nHats', 'Eggs\nMilk\nNew sun cream\nHats')).toBe('Eggs\nMilk\nNew sun cr|eam\nHats');
    expect(follow('|Tent', 'Big tent')).toBe('|Big tent');
  });

  it('finds the nearest place if its line has gone or is a different one', () => {
    expect(follow('Tent, two|\nHats', 'Tent\nHats')).toBe('Tent|\nHats');
    expect(follow('a\nb|\nc', 'a\nc')).toBe('a\nc|');
    expect(follow('a\nb|', 'a')).toBe('a|');
    expect(follow('a|', '')).toBe('|');
    expect(follow('|', 'Tent\nHats')).toBe('|Tent\nHats');
  });
});
