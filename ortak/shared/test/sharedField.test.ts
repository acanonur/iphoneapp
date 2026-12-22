import { describe, expect, it } from 'vitest';
import { mergeText, mergeValue } from '../src/mergeText.js';
import { SharedField, endOfTyping } from '../src/sharedField.js';

describe('a field several people write in', () => {
  it('shows what the others write while nobody types here', () => {
    const field = new SharedField('Tent');
    field.arrived('Tent\nPassports');
    expect([field.shown, field.isUnsaved]).toEqual(['Tent\nPassports', false]);
  });

  it('leaves whoever is typing in peace, and puts both together when they pause', () => {
    const field = new SharedField('Tent');
    field.typed('Tent\nSun c');
    field.arrived('Tent\nPassports');
    expect(field.shown).toBe('Tent\nSun c');
    field.typed('Tent\nSun cream');

    expect(field.settle('Tent\nPassports')).toBe('Tent\nPassports\nSun cream');
    expect([field.shown, field.isUnsaved]).toEqual(['Tent\nPassports\nSun cream', false]);
  });

  it('takes in what has come when what was typed is taken back', () => {
    const field = new SharedField('Tent');
    field.typed('Tents');
    field.arrived('Tent\nPassports');
    field.typed('Tent');
    expect(field.settle('Tent\nPassports')).toBe('Tent\nPassports');
    expect(field.shown).toBe('Tent\nPassports');
  });

  it('does not take back what the others have deleted', () => {
    const field = new SharedField('Tent\nHats');
    field.typed('Tent!\nHats');
    expect(field.settle('Tent')).toBe('Tent!');
  });

  it('understands a key that was pressed before the new text was in the field', () => {
    const field = new SharedField('Tent');
    field.arrived('Tent\nPassports');
    // The field still had "Tent" in it.
    field.typed('Tents');
    expect(field.shown).toBe('Tents\nPassports');
    // And another one, just as quick.
    field.typed('Tents,');
    expect(field.shown).toBe('Tents,\nPassports');
    // Now it has caught up.
    field.typed('Tents, \nPassports');
    expect(field.shown).toBe('Tents, \nPassports');
    expect(field.settle('Tent\nPassports')).toBe('Tents, \nPassports');
  });

  it('does not take it for writing over what is new', () => {
    const field = new SharedField('Hats');
    field.arrived('Tent\nHats');
    // Typed into a field that had only "Hats" in it.
    field.typed('Lamps\nHats');
    expect(field.shown.split('\n').sort()).toEqual(['Hats', 'Lamps', 'Tent']);
  });

  it('understands it even if two new texts had not got there', () => {
    const field = new SharedField('Tent');
    field.arrived('Tent\nPassports');
    field.arrived('Hats\nTent\nPassports');
    field.typed('Tents');
    expect(field.shown).toBe('Hats\nTents\nPassports');
  });

  it('believes somebody who deletes what has just arrived', () => {
    const bitByBit = new SharedField('Tent');
    bitByBit.arrived('Tent\nPassports');
    bitByBit.typed('Tent\nPassport');
    bitByBit.typed('Tent\n');
    bitByBit.typed('Tent');
    expect(bitByBit.settle('Tent\nPassports')).toBe('Tent');

    const atOnce = new SharedField('Tent');
    atOnce.arrived('Tent\nPassports', 1000);
    atOnce.typed('Tent', 3000);
    expect(atOnce.settle('Tent\nPassports')).toBe('Tent');
  });

  it('does not take it for deleting when only the cursor has moved', () => {
    const field = new SharedField('Tent');
    field.arrived('Tent\nPassports', 1000);
    // An iPhone says what is in the field then, and the new text is not there yet.
    field.typed('Tent', 1050);
    expect([field.shown, field.isUnsaved]).toEqual(['Tent\nPassports', false]);
  });

  it('believes somebody who has had time to read it and writes over it', () => {
    const field = new SharedField('Tent');
    field.arrived('Tent\nPassports', 1000);
    field.typed('Tent\nx', 4000);
    expect(field.settle('Tent\nPassports')).toBe('Tent\nx');
  });

  it('knows where the cursor is before the field says so', () => {
    expect(endOfTyping('Tent', 'Tents')).toBe(5);
    expect(endOfTyping('Tent\nHats', 'Tents\nHats')).toBe(5);
    expect(endOfTyping('Tent\nHats', 'Ten\nHats')).toBe(3);
    expect(endOfTyping('aa', 'aaa')).toBe(3);
  });

  it('has only one title', () => {
    const title = new SharedField('Plumber', mergeValue);
    title.typed('Plumber 0171');
    expect(title.settle('Mr Smith')).toBe('Plumber 0171');
    title.arrived('Mr Smith 0171');
    expect(title.shown).toBe('Mr Smith 0171');
  });

  it('ends with the same text for everybody, with all that was typed', () => {
    let seed = 3;
    const random = (below: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * below);
    };

    for (let round = 0; round < 300; round++) {
      // One place where the note is kept, and two people typing word after word,
      // each into their own new lines.
      let saved = random(2) ? 'Packing\n\n- keys' : '';
      const people = ['ada', 'deniz'].map((name) => {
        const field = new SharedField(saved);
        return { name, field, inField: field.shown, last: '', words: 0 };
      });
      const typed: string[] = [];

      for (let step = 0; step < 60; step++) {
        const person = people[random(2)]!;
        const { field, name } = person;
        const what = random(6);
        if (what < 3) {
          // A key goes to whatever is in the field, which can be behind.
          const word = `${name}${person.words++}`;
          const base = person.inField;
          const lines = base.split('\n');
          const at = person.last ? lines.indexOf(person.last) : -1;
          if (at >= 0 && random(2)) {
            person.last = lines[at] = `${lines[at]} ${word}`;
          } else {
            person.last = word;
            if (base === '') lines[0] = word;
            else lines.splice(at >= 0 ? at + 1 : lines.length, 0, word);
          }
          typed.push(word);
          field.typed(lines.join('\n'));
          person.inField = random(3) ? field.shown : lines.join('\n');
        } else if (what < 5) {
          saved = field.settle(saved);
          person.inField = field.shown;
        } else {
          field.arrived(saved);
          person.inField = field.shown;
        }
      }
      for (const { field } of [...people, ...people]) saved = field.settle(saved);
      for (const { field } of people) field.arrived(saved);

      expect(people.map(({ field }) => field.shown)).toEqual([saved, saved]);
      for (const word of typed) expect(saved.split(/\s/), saved).toContain(word);
    }
  });
});

it('is the same text when it is put together twice', () => {
  const once = mergeText('a', 'a\nours', 'a\ntheirs');
  expect(mergeText('a', 'a\nours', once)).toBe(once);
  expect(mergeText('a\ntheirs', once, once)).toBe(once);
});
