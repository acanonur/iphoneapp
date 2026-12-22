import { describe, expect, it } from 'vitest';
import { parseIngredient, parseQuantity, UNIT_ALIASES } from '../src/logic/parseIngredient';
import { UNITS } from '../src/model/types';

describe('parseQuantity', () => {
  it('reads whole numbers and decimals with a point or a comma', () => {
    expect(parseQuantity('2 eggs')).toEqual({ qty: 2, rest: 'eggs' });
    expect(parseQuantity('1.5 l')).toEqual({ qty: 1.5, rest: 'l' });
    expect(parseQuantity('1,5 l')).toEqual({ qty: 1.5, rest: 'l' });
    expect(parseQuantity('250')).toEqual({ qty: 250, rest: '' });
  });

  it('reads fractions and mixed numbers', () => {
    expect(parseQuantity('1/2 cup')).toEqual({ qty: 0.5, rest: 'cup' });
    expect(parseQuantity('1 1/2 cups')).toEqual({ qty: 1.5, rest: 'cups' });
    expect(parseQuantity('3/4 tsp')).toEqual({ qty: 0.75, rest: 'tsp' });
  });

  it('reads Unicode fractions, alone or after a whole number', () => {
    expect(parseQuantity('½ tsp')).toEqual({ qty: 0.5, rest: 'tsp' });
    expect(parseQuantity('1½ tbsp')).toEqual({ qty: 1.5, rest: 'tbsp' });
    expect(parseQuantity('2 ¼ cups')).toEqual({ qty: 2.25, rest: 'cups' });
    expect(parseQuantity('⅛ tsp')).toEqual({ qty: 0.125, rest: 'tsp' });
  });

  it('reads both ends of a range', () => {
    expect(parseQuantity('2-3 tomatoes')).toEqual({ qty: 2, upTo: 3, rest: 'tomatoes' });
    expect(parseQuantity('2 – 3 tomatoes')).toEqual({ qty: 2, upTo: 3, rest: 'tomatoes' });
    expect(parseQuantity('1½–2 cups')).toEqual({ qty: 1.5, upTo: 2, rest: 'cups' });
    expect(parseQuantity('1-1 1/2 cups')).toEqual({ qty: 1, upTo: 1.5, rest: 'cups' });
    expect(parseQuantity('2 to 3 limes')).toEqual({ qty: 2, upTo: 3, rest: 'limes' });
    expect(parseQuantity('2 bis 3 Limetten')).toEqual({ qty: 2, upTo: 3, rest: 'Limetten' });
    expect(parseQuantity('iki veya üç biber')).toEqual({ qty: 2, upTo: 3, rest: 'biber' });
    expect(parseQuantity('beş altı yaprak nane')).toEqual({ qty: 5, upTo: 6, rest: 'yaprak nane' });
  });

  it('gives no upper end that is not above the lower one', () => {
    expect(parseQuantity('3-2 eggs')).toEqual({ qty: 3, rest: 'eggs' });
    expect(parseQuantity('2-2 eggs')).toEqual({ qty: 2, rest: 'eggs' });
  });

  it('reads a whole number and a fraction however they are joined', () => {
    for (const text of ['1 1/2 cups', '1½ cups', '1 ½ cups', '1-1/2 cups', '1- 1/2 cups', '1+1/2 cups', '1 and 1/2 cups', '1 & ½ cups', '11/2 cups']) {
      expect(parseQuantity(text), text).toEqual({ qty: 1.5, rest: 'cups' });
    }
    expect(parseQuantity('1 buçuk bardak')).toEqual({ qty: 1.5, rest: 'bardak' });
    expect(parseQuantity('bir buçuk bardak')).toEqual({ qty: 1.5, rest: 'bardak' });
    expect(parseQuantity('one and a half cups')).toEqual({ qty: 1.5, rest: 'cups' });
  });

  it('reads thousands, and a decimal without its zero', () => {
    expect(parseQuantity('1.000 g Mehl')).toEqual({ qty: 1000, rest: 'g Mehl' });
    expect(parseQuantity('1,500 ml water')).toEqual({ qty: 1500, rest: 'ml water' });
    expect(parseQuantity('1,250 kg un')).toEqual({ qty: 1.25, rest: 'kg un' });
    expect(parseQuantity('0,125 g Safran')).toEqual({ qty: 0.125, rest: 'g Safran' });
    expect(parseQuantity('.75 oz syrup')).toEqual({ qty: 0.75, rest: 'oz syrup' });
    expect(parseQuantity('1,000 grams flour')).toEqual({ qty: 1000, rest: 'grams flour' });
  });

  it('reads thousands at either end of a range', () => {
    expect(parseQuantity('1.000-1.200 g Braten')).toEqual({ qty: 1000, upTo: 1200, rest: 'g Braten' });
    expect(parseQuantity('1.000 bis 1.200 g Braten')).toEqual({ qty: 1000, upTo: 1200, rest: 'g Braten' });
    expect(parseQuantity('800–1.000 g Braten')).toEqual({ qty: 800, upTo: 1000, rest: 'g Braten' });
    expect(parseQuantity('1,000-1,200 g beef')).toEqual({ qty: 1000, upTo: 1200, rest: 'g beef' });
  });

  it('reads numbers written as words', () => {
    expect(parseQuantity('two eggs')).toEqual({ qty: 2, rest: 'eggs' });
    expect(parseQuantity('half a cucumber')).toEqual({ qty: 0.5, rest: 'cucumber' });
    expect(parseQuantity('a pinch of salt')).toEqual({ qty: 1, rest: 'pinch of salt' });
    expect(parseQuantity('eine halbe Gurke')).toEqual({ qty: 0.5, rest: 'Gurke' });
    expect(parseQuantity('drei Eier')).toEqual({ qty: 3, rest: 'Eier' });
    expect(parseQuantity('yarım limon')).toEqual({ qty: 0.5, rest: 'limon' });
    expect(parseQuantity('İki yumurta')).toEqual({ qty: 2, rest: 'yumurta' });
    expect(parseQuantity('on iki adet zeytin')).toEqual({ qty: 12, rest: 'adet zeytin' });
  });

  it('does not take every little word for a number', () => {
    for (const text of ['a little salt', 'a few leaves', 'half and half', 'ein paar Blätter', 'ein wenig Salz', 'bir miktar un', 'altı için', 'on top', 'onion']) {
      expect(parseQuantity(text), text).toBeNull();
    }
  });

  it('leaves a unit glued to the number at the start of the rest', () => {
    expect(parseQuantity('200g flour')).toEqual({ qty: 200, rest: 'g flour' });
    expect(parseQuantity('2EL Öl')).toEqual({ qty: 2, rest: 'EL Öl' });
  });

  it('is null when the text does not start with a number', () => {
    expect(parseQuantity('salt')).toBeNull();
    expect(parseQuantity('pinch of salt')).toBeNull();
    expect(parseQuantity('')).toBeNull();
  });

  it('does not divide by zero', () => {
    expect(parseQuantity('1/0 cup')).toEqual({ qty: 1, rest: '/0 cup' });
  });
});

describe('UNIT_ALIASES', () => {
  it('only maps to real units', () => {
    for (const unit of Object.values(UNIT_ALIASES)) expect(UNITS).toContain(unit);
  });

  it('holds the multi-word units as plain phrases', () => {
    expect(UNIT_ALIASES['yemek kaşığı']).toBe('tbsp');
    expect(UNIT_ALIASES['çay kaşığı']).toBe('tsp');
    expect(UNIT_ALIASES['tatlı kaşığı']).toBe('dessertspoon');
    expect(UNIT_ALIASES['su bardağı']).toBe('glass');
    expect(UNIT_ALIASES['çay bardağı']).toBe('teaglass');
    expect(UNIT_ALIASES['fl oz']).toBe('floz');
    expect(UNIT_ALIASES['fluid ounces']).toBe('floz');
  });

  it('is all lower case', () => {
    for (const key of Object.keys(UNIT_ALIASES)) expect(key).toBe(key.toLowerCase());
  });
});

describe('parseIngredient in English', () => {
  it('reads weight with or without a space', () => {
    expect(parseIngredient('200 g flour')).toEqual({ qty: 200, unit: 'g', name: 'flour' });
    expect(parseIngredient('200g flour')).toEqual({ qty: 200, unit: 'g', name: 'flour' });
    expect(parseIngredient('250ml milk')).toEqual({ qty: 250, unit: 'ml', name: 'milk' });
  });

  it('reads spoons and cups with fractions', () => {
    expect(parseIngredient('1 1/2 cups milk')).toEqual({ qty: 1.5, unit: 'cup', name: 'milk' });
    expect(parseIngredient('½ tsp salt')).toEqual({ qty: 0.5, unit: 'tsp', name: 'salt' });
    expect(parseIngredient('1½ tbsp olive oil')).toEqual({ qty: 1.5, unit: 'tbsp', name: 'olive oil' });
  });

  it('accepts capitals and a full stop after the unit', () => {
    expect(parseIngredient('2 Tbsp. honey')).toEqual({ qty: 2, unit: 'tbsp', name: 'honey' });
    expect(parseIngredient('1 Cup rice')).toEqual({ qty: 1, unit: 'cup', name: 'rice' });
  });

  it('drops "of" and "of the" after the unit', () => {
    expect(parseIngredient('2 cups of sugar')).toEqual({ qty: 2, unit: 'cup', name: 'sugar' });
    expect(parseIngredient('1 pinch of the good salt')).toEqual({ qty: 1, unit: 'pinch', name: 'good salt' });
  });

  it('does not strip "of" from the middle of a word', () => {
    expect(parseIngredient('100 g offal')).toEqual({ qty: 100, unit: 'g', name: 'offal' });
  });

  it('reads two-word units before one-word ones', () => {
    expect(parseIngredient('2 fl oz gin')).toEqual({ qty: 2, unit: 'floz', name: 'gin' });
    expect(parseIngredient('1 fluid ounce lime juice')).toEqual({ qty: 1, unit: 'floz', name: 'lime juice' });
  });

  it('reads bar and pantry units', () => {
    expect(parseIngredient('5 cl gin')).toEqual({ qty: 5, unit: 'cl', name: 'gin' });
    expect(parseIngredient('1 can chickpeas')).toEqual({ qty: 1, unit: 'can', name: 'chickpeas' });
    expect(parseIngredient('2 dashes Angostura bitters')).toEqual({ qty: 2, unit: 'dash', name: 'Angostura bitters' });
  });

  it('counts things that have no unit', () => {
    expect(parseIngredient('2 eggs')).toEqual({ qty: 2, unit: null, name: 'eggs' });
    expect(parseIngredient('2-3 tomatoes')).toEqual({ qty: 2, upTo: 3, unit: null, name: 'tomatoes' });
  });

  it('reads the shorthand of handwritten cards, where the case matters', () => {
    expect(parseIngredient('2 T butter')).toEqual({ qty: 2, unit: 'tbsp', name: 'butter' });
    expect(parseIngredient('2 t butter')).toEqual({ qty: 2, unit: 'tsp', name: 'butter' });
    expect(parseIngredient('1/2 C. sugar')).toEqual({ qty: 0.5, unit: 'cup', name: 'sugar' });
  });

  it('keeps the size in brackets as a note, before or after the unit', () => {
    expect(parseIngredient('2 tbsp (30 ml) lime juice')).toEqual({ qty: 2, unit: 'tbsp', name: 'lime juice', note: '30 ml' });
    expect(parseIngredient('1 (400 g) can lentils, drained')).toEqual({ qty: 1, unit: 'can', name: 'lentils', note: 'drained, 400 g' });
  });

  it('drops the amount in the other system, which the app works out itself', () => {
    expect(parseIngredient('100g/3½oz butter')).toEqual({ qty: 100, unit: 'g', name: 'butter' });
    expect(parseIngredient('250ml / 9fl oz milk')).toEqual({ qty: 250, unit: 'ml', name: 'milk' });
    expect(parseIngredient('1.5 lb / 700 g pumpkin')).toEqual({ qty: 1.5, unit: 'lb', name: 'pumpkin' });
  });

  it('keeps how full the spoon is as a note', () => {
    expect(parseIngredient('1 heaped tbsp cocoa')).toEqual({ qty: 1, unit: 'tbsp', name: 'cocoa', note: 'heaped' });
    expect(parseIngredient('a heaped tsp of paprika')).toEqual({ qty: 1, unit: 'tsp', name: 'paprika', note: 'heaped' });
  });

  it('finds the amount behind the name', () => {
    expect(parseIngredient('Flour: 500 g')).toEqual({ qty: 500, unit: 'g', name: 'Flour' });
    expect(parseIngredient('Eggs – 4 medium')).toEqual({ qty: 4, unit: null, name: 'Eggs', note: 'medium' });
    expect(parseIngredient('Butter (soft) – 50 g')).toEqual({ qty: 50, unit: 'g', name: 'Butter', note: 'soft' });
    expect(parseIngredient('Vanilla (2 tsp)')).toEqual({ qty: 2, unit: 'tsp', name: 'Vanilla' });
  });

  it('finds any kind of amount there', () => {
    const amount = (line: string) => {
      const { qty, upTo, unit, name } = parseIngredient(line);
      return [name, qty, upTo ?? qty, unit];
    };
    expect(amount('Flour: 1-1/2 cups')).toEqual(['Flour', 1.5, 1.5, 'cup']);
    expect(amount('Milk: 1 and 1/2 cups')).toEqual(['Milk', 1.5, 1.5, 'cup']);
    expect(amount('Parmesan – 1 to 2 cups')).toEqual(['Parmesan', 1, 2, 'cup']);
    expect(amount('Knoblauch: 2 bis 3 Zehen')).toEqual(['Knoblauch', 2, 3, 'clove']);
    expect(amount('Un: 1 buçuk su bardağı')).toEqual(['Un', 1.5, 1.5, 'glass']);
    expect(amount('Tuz: yarım çay kaşığı')).toEqual(['Tuz', 0.5, 0.5, 'tsp']);
  });

  it('knows what the amount is for from what it is', () => {
    expect(parseIngredient('Topping: 200 g feta')).toEqual({ qty: 200, unit: 'g', name: 'feta', note: 'Topping' });
    expect(parseIngredient('Boden: 200 g Kekse')).toEqual({ qty: 200, unit: 'g', name: 'Kekse', note: 'Boden' });
    expect(parseIngredient('Sos için: 2 yemek kaşığı yoğurt')).toMatchObject({ qty: 2, unit: 'tbsp', name: 'yoğurt' });
  });

  it('leaves a number alone that says something else', () => {
    for (const name of [
      'Whole chicken, cut into 8 pieces',
      'Kaffee für 2 Tassen',
      'Ice for 2 glasses',
      'Vitamin D 3',
      'Yarım yağlı süt',
      'Five spice powder',
      'Four cheese ravioli',
    ]) {
      expect(parseIngredient(name), name).toEqual({ qty: null, unit: null, name });
    }
  });

  it('reads the unit in front of a stray comma', () => {
    expect(parseIngredient('2 tbsp, hot espresso')).toEqual({ qty: 2, unit: 'tbsp', name: 'hot espresso' });
    expect(parseIngredient('1 TL, gestr. Zimt')).toEqual({ qty: 1, unit: 'tsp', name: 'Zimt', note: 'gestr.' });
  });

  it('knows a city from a piece', () => {
    expect(parseIngredient('2 St. Louis ribs')).toEqual({ qty: 2, unit: null, name: 'St. Louis ribs' });
    expect(parseIngredient('2 St. Eier')).toEqual({ qty: 2, unit: 'piece', name: 'Eier' });
  });

  it('leaves digits alone that belong to a name', () => {
    for (const name of ['7UP', '3in1 spice mix', 'Type 00 flour', 'Juice of 1 orange', 'Milk 3.5%', 'cream: 30 % fat']) {
      expect(parseIngredient(name), name).toEqual({ qty: null, unit: null, name });
    }
  });

  it('drops words that only say the amount is rough', () => {
    expect(parseIngredient('about 200 g rice')).toEqual({ qty: 200, unit: 'g', name: 'rice' });
    expect(parseIngredient('~2 cups stock')).toEqual({ qty: 2, unit: 'cup', name: 'stock' });
    expect(parseIngredient('roughly chopped parsley')).toEqual({ qty: null, unit: null, name: 'roughly chopped parsley' });
  });

  it('keeps a line without a number whole', () => {
    expect(parseIngredient('salt')).toEqual({ qty: null, unit: null, name: 'salt' });
    expect(parseIngredient('Ice cubes')).toEqual({ qty: null, unit: null, name: 'Ice cubes' });
  });

  it('treats a unit word with nothing after it as the ingredient', () => {
    expect(parseIngredient('2 cloves')).toEqual({ qty: 2, unit: null, name: 'cloves' });
    expect(parseIngredient('3 Leaves')).toEqual({ qty: 3, unit: null, name: 'Leaves' });
  });
});

describe('parseIngredient notes', () => {
  it('strips a bullet and takes everything after the first comma as the note', () => {
    expect(parseIngredient('- 1 onion, finely chopped')).toEqual({ qty: 1, unit: null, name: 'onion', note: 'finely chopped' });
    expect(parseIngredient('• 2 carrots, peeled, grated')).toEqual({ qty: 2, unit: null, name: 'carrots', note: 'peeled, grated' });
    expect(parseIngredient('* 1 lemon')).toEqual({ qty: 1, unit: null, name: 'lemon' });
    expect(parseIngredient('– 1 lime')).toEqual({ qty: 1, unit: null, name: 'lime' });
  });

  it('strips the tick boxes and pictures of a pasted list', () => {
    for (const mark of ['▢ ', '☐ ', '✔️ ', '🔸', '🥚 ', '👉🏽 ', '• • ']) {
      expect(parseIngredient(`${mark}2 eggs`), mark).toEqual({ qty: 2, unit: null, name: 'eggs' });
    }
  });

  it('drops a footnote star and a closing full stop, but not the one of an abbreviation', () => {
    expect(parseIngredient('200 g flour*')).toEqual({ qty: 200, unit: 'g', name: 'flour' });
    expect(parseIngredient('200 g flour.')).toEqual({ qty: 200, unit: 'g', name: 'flour' });
    expect(parseIngredient('Salz n. B.')).toEqual({ qty: null, unit: null, name: 'Salz n. B.' });
  });

  it('keeps the second of two amounts as a note, and adds up what a scale or a jug shows', () => {
    expect(parseIngredient('1/4 cup + 2 tbsp sugar')).toEqual({ qty: 0.25, unit: 'cup', name: 'sugar', note: '+ 2 tbsp' });
    expect(parseIngredient('1 su bardağı ve 2 yemek kaşığı un')).toEqual({ qty: 1, unit: 'glass', name: 'un', note: '+ 2 yemek kaşığı' });
    expect(parseIngredient('1 cup minus 1 tbsp milk')).toEqual({ qty: 1, unit: 'cup', name: 'milk', note: 'minus 1 tbsp' });
    expect(parseIngredient('200g + 50g Zucker')).toEqual({ qty: 250, unit: 'g', name: 'Zucker', note: '200 g + 50g' });
    expect(parseIngredient('1 kg 200 g un')).toEqual({ qty: 1.2, unit: 'kg', name: 'un' });
    expect(parseIngredient('1 lb 4 oz ground beef')).toEqual({ qty: 1.25, unit: 'lb', name: 'ground beef' });
    // Another ingredient, and no second amount.
    expect(parseIngredient('2 cups + more for dusting flour').name).toBe('+ more for dusting flour');
    expect(parseIngredient('1 tsp salt and 1/2 tsp pepper').name).toBe('salt and 1/2 tsp pepper');
  });

  it('keeps a weight behind a stroke, but not the same volume once more', () => {
    expect(parseIngredient('1 cup/125 g flour')).toEqual({ qty: 1, unit: 'cup', name: 'flour', note: '125 g' });
    expect(parseIngredient('30 g / 2 EL Zucker')).toEqual({ qty: 30, unit: 'g', name: 'Zucker', note: '2 EL' });
    expect(parseIngredient('1 cup / 240 ml milk')).toEqual({ qty: 1, unit: 'cup', name: 'milk' });
  });

  it('takes a closing bracket as the note', () => {
    expect(parseIngredient('400 g tomatoes (canned)')).toEqual({ qty: 400, unit: 'g', name: 'tomatoes', note: 'canned' });
  });

  it('does not split on a comma inside brackets', () => {
    expect(parseIngredient('400 g tomatoes (canned, chopped)')).toEqual({
      qty: 400,
      unit: 'g',
      name: 'tomatoes',
      note: 'canned, chopped',
    });
  });

  it('keeps both a bracket and a comma note', () => {
    expect(parseIngredient('400 g tomatoes (canned), drained')).toEqual({
      qty: 400,
      unit: 'g',
      name: 'tomatoes',
      note: 'canned, drained',
    });
  });

  it('finds a note on a line without a quantity', () => {
    expect(parseIngredient('salt, to taste')).toEqual({ qty: null, unit: null, name: 'salt', note: 'to taste' });
  });

  it('keeps a list without amounts whole, so that nothing is missing on the shopping list', () => {
    for (const name of ['salt, pepper, paprika', 'Salz, Pfeffer', 'tuz, karabiber, pul biber', 'Peynir, maydanoz', 'salt, black pepper']) {
      expect(parseIngredient(name), name).toEqual({ qty: null, unit: null, name });
    }
  });

  it('still sees a remark on a line without an amount', () => {
    expect(parseIngredient('parsley, chopped')).toEqual({ qty: null, unit: null, name: 'parsley', note: 'chopped' });
    expect(parseIngredient('Petersilie, fein gehackt')).toEqual({ qty: null, unit: null, name: 'Petersilie', note: 'fein gehackt' });
    expect(parseIngredient('Salz, nach Geschmack')).toEqual({ qty: null, unit: null, name: 'Salz', note: 'nach Geschmack' });
    expect(parseIngredient('nane, süslemek için')).toEqual({ qty: null, unit: null, name: 'nane', note: 'süslemek için' });
    expect(parseIngredient('Lime wedges, (for serving)')).toEqual({ qty: null, unit: null, name: 'Lime wedges', note: 'for serving' });
  });

  it('keeps the note when the unit word turns out to be the ingredient', () => {
    expect(parseIngredient('2 cloves (crushed)')).toEqual({ qty: 2, unit: null, name: 'cloves', note: 'crushed' });
    expect(parseIngredient('2 cloves, crushed')).toEqual({ qty: 2, unit: null, name: 'cloves', note: 'crushed' });
  });

  it('does not take a decimal comma for the start of a note', () => {
    expect(parseIngredient('1 Dose Mais (à 0,4 l)')).toEqual({ qty: 1, unit: 'can', name: 'Mais', note: 'à 0,4 l' });
    expect(parseIngredient('1 paket süt 0,5 litre')).toEqual({ qty: 1, unit: 'packet', name: 'süt 0,5 litre' });
  });

  it('collapses stray whitespace', () => {
    expect(parseIngredient('   200   g    plain   flour  ')).toEqual({ qty: 200, unit: 'g', name: 'plain flour' });
  });

  it('copes with an empty line', () => {
    expect(parseIngredient('')).toEqual({ qty: null, unit: null, name: '' });
  });
});

describe('parseIngredient in German', () => {
  it('reads Esslöffel and Teelöffel abbreviations, glued or not', () => {
    expect(parseIngredient('2 EL Olivenöl')).toEqual({ qty: 2, unit: 'tbsp', name: 'Olivenöl' });
    expect(parseIngredient('2EL Olivenöl')).toEqual({ qty: 2, unit: 'tbsp', name: 'Olivenöl' });
    expect(parseIngredient('1 TL Salz')).toEqual({ qty: 1, unit: 'tsp', name: 'Salz' });
  });

  it('reads counted units', () => {
    expect(parseIngredient('1 Prise Zucker')).toEqual({ qty: 1, unit: 'pinch', name: 'Zucker' });
    expect(parseIngredient('3 Zehen Knoblauch')).toEqual({ qty: 3, unit: 'clove', name: 'Knoblauch' });
    expect(parseIngredient('1 Dose Kichererbsen')).toEqual({ qty: 1, unit: 'can', name: 'Kichererbsen' });
    expect(parseIngredient('2 Blätter Gelatine')).toEqual({ qty: 2, unit: 'leaf', name: 'Gelatine' });
  });

  it('reads a decimal comma', () => {
    expect(parseIngredient('1,5 l Wasser')).toEqual({ qty: 1.5, unit: 'l', name: 'Wasser' });
  });

  it('leaves a line without a number as written', () => {
    expect(parseIngredient('Salz und Pfeffer')).toEqual({ qty: null, unit: null, name: 'Salz und Pfeffer' });
  });

  it('reads packets, cups from the cupboard and a German pound', () => {
    expect(parseIngredient('1 Pck. Vanillezucker')).toEqual({ qty: 1, unit: 'packet', name: 'Vanillezucker' });
    expect(parseIngredient('½ Päckchen Backpulver')).toEqual({ qty: 0.5, unit: 'packet', name: 'Backpulver' });
    expect(parseIngredient('2 Tassen Mehl')).toEqual({ qty: 2, unit: 'glass', name: 'Mehl' });
    expect(parseIngredient('1 Pfund Kartoffeln')).toEqual({ qty: 500, unit: 'g', name: 'Kartoffeln' });
    expect(parseIngredient('2-3 Pfund Kürbis')).toEqual({ qty: 1000, upTo: 1500, unit: 'g', name: 'Kürbis' });
  });

  it('reads optional endings, glued names and amounts behind the name', () => {
    expect(parseIngredient('1 Zwiebel(n)')).toEqual({ qty: 1, unit: null, name: 'Zwiebel' });
    expect(parseIngredient('3 Zwiebel(n), fein gewürfelt')).toEqual({ qty: 3, unit: null, name: 'Zwiebeln', note: 'fein gewürfelt' });
    expect(parseIngredient('250 gMehl')).toEqual({ qty: 250, unit: 'g', name: 'Mehl' });
    expect(parseIngredient('Mehl 500g')).toEqual({ qty: 500, unit: 'g', name: 'Mehl' });
    expect(parseIngredient('2 x Paprika, rot')).toEqual({ qty: 2, unit: null, name: 'Paprika', note: 'rot' });
  });

  it('reads a splash, and spoons that are level or heaped', () => {
    expect(parseIngredient('1 Schuss Weißwein')).toEqual({ qty: 1, unit: 'dash', name: 'Weißwein' });
    expect(parseIngredient('1 gestr. TL Natron')).toEqual({ qty: 1, unit: 'tsp', name: 'Natron', note: 'gestr.' });
    expect(parseIngredient('ca. 2 gehäufte EL Kakao')).toEqual({ qty: 2, unit: 'tbsp', name: 'Kakao', note: 'gehäufte' });
  });
});

describe('parseIngredient in Turkish', () => {
  it('reads the two-word spoon and glass units', () => {
    expect(parseIngredient('1 yemek kaşığı domates salçası')).toEqual({ qty: 1, unit: 'tbsp', name: 'domates salçası' });
    expect(parseIngredient('2 su bardağı un')).toEqual({ qty: 2, unit: 'glass', name: 'un' });
    expect(parseIngredient('1 çay kaşığı kimyon')).toEqual({ qty: 1, unit: 'tsp', name: 'kimyon' });
    expect(parseIngredient('1 tatlı kaşığı pul biber')).toEqual({ qty: 1, unit: 'dessertspoon', name: 'pul biber' });
    expect(parseIngredient('yarım çay bardağı zeytinyağı')).toEqual({ qty: 0.5, unit: 'teaglass', name: 'zeytinyağı' });
    expect(parseIngredient('1 kahve fincanı irmik')).toEqual({ qty: 1, unit: 'coffeecup', name: 'irmik' });
    expect(parseIngredient('2 avuç ıspanak')).toEqual({ qty: 2, unit: 'handful', name: 'ıspanak' });
    expect(parseIngredient('1 paket kabartma tozu')).toEqual({ qty: 1, unit: 'packet', name: 'kabartma tozu' });
  });

  it('reads the abbreviations of recipe videos', () => {
    expect(parseIngredient('3 YK yoğurt')).toEqual({ qty: 3, unit: 'tbsp', name: 'yoğurt' });
    expect(parseIngredient('1 ÇK tuz')).toEqual({ qty: 1, unit: 'tsp', name: 'tuz' });
    expect(parseIngredient('2 SB un')).toEqual({ qty: 2, unit: 'glass', name: 'un' });
  });

  it('leaves a measure alone that it does not know', () => {
    expect(parseIngredient('1 kepçe tavuk suyu')).toEqual({ qty: 1, unit: null, name: 'kepçe tavuk suyu' });
    expect(parseIngredient('1 su bardağından 1 parmak eksik süt')).toEqual({
      qty: 1,
      unit: null,
      name: 'su bardağından 1 parmak eksik süt',
    });
  });

  it('reads Turkish units written in capitals', () => {
    expect(parseIngredient('1 YEMEK KAŞIĞI tereyağı')).toEqual({ qty: 1, unit: 'tbsp', name: 'tereyağı' });
  });

  it('reads counted units', () => {
    expect(parseIngredient('2 diş sarımsak')).toEqual({ qty: 2, unit: 'clove', name: 'sarımsak' });
    expect(parseIngredient('1 demet maydanoz')).toEqual({ qty: 1, unit: 'bunch', name: 'maydanoz' });
    expect(parseIngredient('3 adet yumurta')).toEqual({ qty: 3, unit: 'piece', name: 'yumurta' });
  });

  it('reads the one-word glass without mistaking the next word', () => {
    expect(parseIngredient('1 bardak süt')).toEqual({ qty: 1, unit: 'glass', name: 'süt' });
  });

  it('reads a decimal comma with a note', () => {
    expect(parseIngredient('1,5 kg kuzu eti, kuşbaşı')).toEqual({ qty: 1.5, unit: 'kg', name: 'kuzu eti', note: 'kuşbaşı' });
  });
});
