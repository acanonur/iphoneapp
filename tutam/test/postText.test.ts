import { describe, expect, it } from 'vitest';
import { draftFromText } from '../src/logic/recipeDraft';

/** Texts people paste or share. All of them are made up; each stands for a way of writing that a real one had. */

const read = (...lines: string[]) => {
  const draft = draftFromText(lines.join('\n'));
  expect(draft).not.toBeNull();
  return draft!;
};

describe('a list that lost its line breaks', () => {
  it('is cut in front of every amount', () => {
    expect(
      read(
        'Einfacher Hefezopf',
        '500 g Mehl 250 ml Milch 1 Würfel Hefe 80 g Zucker 1 TL Salz 2 Eier',
        'Alles zu einem glatten Teig verkneten und eine Stunde gehen lassen. Flechten und bei 180 Grad 30 Minuten backen.',
      ),
    ).toMatchObject({
      title: 'Einfacher Hefezopf',
      ingredients: ['500 g Mehl', '250 ml Milch', '1 Würfel Hefe', '80 g Zucker', '1 TL Salz', '2 Eier'],
    });
    expect(
      read(
        'Peynirli Poğaça',
        '1 su bardağı süt yarım su bardağı sıvı yağ 1 paket instant maya 4 su bardağı un 200 gr beyaz peynir',
        'Süt, yağ ve mayayı karıştırıp unu ekleyin, hamuru yoğurun. Peyniri koyup kapatın ve pişirin.',
      ).ingredients,
    ).toEqual([
      '1 su bardağı süt',
      'yarım su bardağı sıvı yağ',
      '1 paket instant maya',
      '4 su bardağı un',
      '200 gr beyaz peynir',
    ]);
  });

  it('keeps an amount that says more about the one before it', () => {
    expect(
      read(
        'Banana bread',
        '3 ripe bananas 200 g flour 100 g butter or 80 ml oil 2 eggs 1 can (400 g) coconut milk 1 tsp baking soda',
        'Mash the bananas, stir in the rest and bake for 50 minutes.',
      ).ingredients,
    ).toEqual([
      '3 ripe bananas',
      '200 g flour',
      '100 g butter or 80 ml oil',
      '2 eggs',
      '1 can (400 g) coconut milk',
      '1 tsp baking soda',
    ]);
  });

  it('is no list when a shop wrote it', () => {
    expect(draftFromText('Köyden yeni geldi: 500 g bal 250 TL 1 kg ceviz 400 TL 250 g tereyağı 180 TL')).toBeNull();
  });
});

describe('the lines of a list', () => {
  it('lose the numbers that count them, but no range', () => {
    const steps = ['Yapılışı', 'Suyu ve şekeri karıştırıp unu ekleyin, hamuru yoğurun.', 'Yumurta sürüp pişirin.'];
    expect(
      read('POĞAÇA', '', 'MALZEMELER', '1- 500 ml süt', '2- 90 gr şeker', '3- 1 kg un', '4- 3 adet yumurta', ...steps)
        .ingredients,
    ).toEqual(['500 ml süt', '90 gr şeker', '1 kg un', '3 adet yumurta']);
    const ranges = ['1-2 yumurta', '2-3 su bardağı un', '3-4 yemek kaşığı şeker'];
    expect(read('Kek', '', 'Malzemeler', ...ranges, ...steps).ingredients).toEqual(ranges);
  });

  it('may say what they are for, with an amount or without', () => {
    const list = ['500 g Mehl', '250 ml Milch', '1 Würfel Hefe', 'Zum Bestreichen: 1 Eigelb', 'Für die Form: Butter'];
    expect(
      read('Hefezopf', '', 'Zutaten', ...list, '', 'Zubereitung', 'Alles verkneten und backen.').ingredients,
    ).toEqual(list);
    const curry = ['500 g fish', '400 ml coconut milk', 'To serve: rice', 'For serving: lemon wedges'];
    expect(
      read('Fish curry', '', 'Ingredients', ...curry, '', 'Method', 'Heat the milk, add the fish and simmer.')
        .ingredients,
    ).toEqual(curry);
  });

  it('may be nothing but vegetables or fruit, and small letters', () => {
    const list = ['2 zwiebeln', '3 karotten', '4 kartoffeln', '1 l wasser'];
    expect(
      read('gemüsesuppe', '', ...list, '', 'alles klein schneiden und weich kochen.', 'mit salz abschmecken.'),
    ).toMatchObject({ ingredients: list, steps: ['alles klein schneiden und weich kochen.', 'mit salz abschmecken.'] });
    expect(
      read(
        'Fruit salad',
        '',
        '2 apples',
        '3 bananas',
        '1 mango',
        '',
        'Peel and chop the fruit.',
        'Mix and chill for 20 minutes.',
      ).ingredients,
    ).toHaveLength(3);
    expect(
      draftFromText('Workout\n\n3 sets\n12 squats\n10 lunges\n\nRepeat everything.\nRest for 2 minutes.'),
    ).toBeNull();
  });

  it('hold a remark about one of them', () => {
    const list = [
      '1 onion',
      '2 carrots',
      'Onions sliced (i take 2-3 if they are small)',
      '6 cups of broth, any kind you like. I would make it myself',
      '1 tsp salt',
    ];
    const steps = ['Chop the onion and the carrots and fry them.', 'Pour in the stock and simmer for 30 minutes.'];
    expect(read('Chicken soup', '', ...list, '', ...steps)).toMatchObject({ ingredients: list, steps });
  });

  it('may have no amount, at the end of the list as well', () => {
    const chicken = read(
      'One-Pan Lemon Chicken',
      '',
      'Ingredients:',
      '4 chicken thighs',
      '3 tbsp olive oil',
      '4 garlic cloves',
      'Salt and freshly ground black pepper to taste',
      '',
      '1. Season the chicken.',
      '2. Fry it in the oil for 10 minutes.',
    );
    expect(chicken.ingredients.at(-1)).toBe('Salt and freshly ground black pepper to taste');
    expect(chicken.steps).toHaveLength(2);
  });

  it('may be the peel of a fruit, which is no order to peel it', () => {
    const cake = read(
      'Zitronenkuchen',
      '',
      'Zutaten:',
      '250 g Mehl',
      '200 g Zucker',
      '4 Eier',
      'Schale einer Bio-Zitrone',
      '1 Pck. Backpulver',
      '',
      'Alles verrühren.',
      '45 Minuten bei 180 Grad backen.',
    );
    expect(cake.ingredients.slice(-2)).toEqual(['Schale einer Bio-Zitrone', '1 Pck. Backpulver']);
    expect(cake.steps).toEqual(['Alles verrühren.', '45 Minuten bei 180 Grad backen.']);
  });

  it('go on behind a remark in brackets', () => {
    expect(
      read(
        'Shortbread',
        '200 g flour',
        '2 eggs',
        '100 g butter',
        '(at room temperature)',
        '1 tsp salt',
        'Mix the flour and the butter.',
        'Bake for 20 minutes.',
      ).ingredients,
    ).toContain('1 tsp salt');
  });

  it('may name their use without a colon, in the three languages', () => {
    const rolls = read(
      'Brötchen',
      '',
      'Zutaten:',
      '500 g Mehl',
      '300 ml Wasser',
      '1 Würfel Hefe',
      'Zum Bestreuen Sesam',
      'Für die Form Butter',
      '',
      'Zubereitung:',
      'Alles verkneten.',
      '20 Minuten backen.',
    );
    expect(rolls.ingredients.slice(3)).toEqual(['Zum Bestreuen Sesam', 'Für die Form Butter']);
    const chicken = read(
      'Lemon Chicken',
      '',
      'Ingredients:',
      '4 chicken breasts',
      '2 lemons',
      '3 tbsp olive oil',
      'For garnish parsley',
      '',
      'Method:',
      '1. Fry the chicken in the oil for 10 minutes.',
      '2. Add the lemon juice and serve.',
    );
    expect(chicken.ingredients.at(-1)).toBe('For garnish parsley');
    const cake = read(
      'Cevizli Kek',
      '',
      'Malzemeler:',
      '3 yumurta',
      '2 su bardağı un',
      'Ceviz içi',
      'Pudra şekeri, süslemek için',
      'Un tezgah için',
      '',
      'Yapılışı:',
      'Yumurta ve şekeri çırpın.',
      '180 derecede 40 dakika pişirin.',
    );
    expect(cake.ingredients.slice(2)).toEqual(['Ceviz içi', 'Pudra şekeri, süslemek için', 'Un tezgah için']);
  });

  it('stand below the names of parts, which are none of them', () => {
    expect(
      read(
        'Karnıyarık',
        '',
        'Malzemeler:',
        '4 patlıcan',
        'İç harcı için',
        '200 g kıyma',
        '1 soğan',
        'Sosu için',
        '1 yemek kaşığı salça',
        'Üzeri için',
        '2 domates',
        '',
        'Yapılışı:',
        'Patlıcanları kızartın.',
        'İç harcı doldurun ve fırınlayın.',
      ).ingredients,
    ).toEqual(['4 patlıcan', '200 g kıyma', '1 soğan', '1 yemek kaşığı salça', '2 domates']);
  });
});

describe('the steps of a method', () => {
  it('are steps whatever their verb, also without a heading', () => {
    const steps = [
      'Kartoffeln schälen und in Scheiben schneiden.',
      'Zwiebeln anbraten, bis sie weich sind.',
      'Kartoffeln dazugeben und 20 Minuten braten.',
      'Mit Salz würzen und servieren.',
    ];
    expect(read('Kartoffelpfanne', '500 g Kartoffeln', '2 Zwiebeln', '3 EL Öl', '', ...steps).steps).toEqual(steps);
  });

  it.each([
    [
      'Mercimek çorbası',
      ['Malzemeler', '1 su bardağı mercimek', '1 soğan', '1 litre su'],
      'Yapılışı',
      [
        'Soğanı kavurun',
        'Mercimeği ekleyin',
        'Suyu ekleyip pişirin',
        'Altını kısın',
        'Blendırdan geçirin',
        'Servis yapın',
      ],
    ],
    [
      'Steak',
      ['Ingredients', '2 steaks', '1 tbsp oil', 'Salt'],
      'Method',
      ['Heat the pan', 'Sear the steaks', 'Turn them over', 'Rest them for 5 minutes'],
    ],
    [
      'Kartoffelsuppe',
      ['Zutaten', '500 g Kartoffeln', '1 l Brühe', '1 Zwiebel'],
      'Zubereitung',
      ['Zwiebel anbraten', 'Kartoffeln dazu', 'Brühe angießen', '20 Minuten kochen', 'Abschmecken'],
    ],
  ])('may be as short as in %s', (title, list, heading, steps) => {
    const draft = read(title, '', ...list, '', heading, ...steps);
    expect(draft.ingredients).toEqual(list.slice(1));
    expect(draft.steps).toEqual(steps);
  });

  it('are put together again when a narrow window has cut them', () => {
    const wrapped = [
      'Lauch putzen, in Ringe schneiden und in der',
      'Butter andünsten, mit',
      'Sahne ablöschen und zehn Minuten',
      'köcheln lassen. Mit Salz',
      'und Pfeffer abschmecken.',
    ];
    const list = ['2 Stangen Lauch', '200 ml Sahne', '1 EL Butter'];
    expect(read('Lauchgemüse', '', 'Zutaten', ...list, '', 'Zubereitung', ...wrapped).steps).toEqual([
      wrapped.join(' '),
    ]);
  });

  it('lose the numbers of an advertisement and the times behind them', () => {
    expect(
      read(
        'Poğaça',
        '500 g un',
        '200 ml süt',
        '1 yumurta',
        '',
        'Sütü ısıtıp mayayı ekleyin.',
        '16389',
        'Unu ekleyip yoğurun.',
      ).steps,
    ).toEqual(['Sütü ısıtıp mayayı ekleyin.', 'Unu ekleyip yoğurun.']);
    const cake = read(
      'Rührkuchen',
      '',
      'Zutaten: 200 g Mehl, 3 Eier, 150 g Zucker',
      '',
      'Zubereitung: Alles verrühren und 45 Minuten backen. Auskühlen lassen. Arbeitszeit: 20 Min. Backzeit: 45 Min.',
    );
    expect(cake).toMatchObject({ prepMinutes: 20, cookMinutes: 45 });
    expect(cake.steps.join(' ')).not.toMatch(/zeit/);
  });

  it('are divided where a full stop has no space behind it, but no address is', () => {
    const list = ['500 gr un', '200 ml sut', '1 paket maya'];
    const glued = 'sutu isitip mayayi ekliyoruz.unu ekleyip yoguruyoruz.sekil verip pisiriyoruz.';
    expect(read('kolay pogaca', 'malzemeler', ...list, 'yapilisi', glued).steps.join(' ')).toBe(
      'sutu isitip mayayi ekliyoruz. unu ekleyip yoguruyoruz. sekil verip pisiriyoruz.',
    );
    const named = 'Alles nach einem Rezept von example.com verrühren, wie bei example.com backen.';
    expect(read('Kuchen', '', 'Zutaten', '200 g Mehl', '3 Eier', '', 'Zubereitung', named).steps.join(' ')).not.toMatch(
      /\. com/,
    );
  });

  it('tell the cook to watch the pot, and not to follow an account', () => {
    const coffee = ['Türk kahvesi', '', 'Malzemeler', '1 fincan su', '1 tatlı kaşığı kahve', '', 'Yapılışı'];
    const watch = 'Suyu cezveye koyup kahveyi ekleyin. Pişmesini takip edin.';
    expect(read(...coffee, watch, 'Fincana dökün.').steps).toEqual([watch, 'Fincana dökün.']);
    const follow = 'Fincana dökün. Sayfamı takip etmeyi unutmayın!';
    expect(read(...coffee, 'Suyu cezveye koyup kahveyi ekleyin.', follow).steps).toEqual([
      'Suyu cezveye koyup kahveyi ekleyin.',
      'Fincana dökün.',
    ]);
  });

  it('say how the dough is shared out, and not for how many it is', () => {
    const list = ['500 g kıyma', '1 soğan', '1 yumurta'];
    expect(
      read('Köfte', '', 'Malzemeler', ...list, '', 'Yapılışı', 'Yoğurup 4 porsiyona ayırın.', 'Pişirin.').servings,
    ).toBeNull();
    expect(read('Köfte', '4 kişilik', '', 'Malzemeler', ...list, '', 'Yapılışı', 'Yoğurup pişirin.').servings).toBe(4);
  });
});

describe('the name of a dish in a text', () => {
  const list = ['200 g flour', '3 eggs', '150 g sugar'];
  const recipe = ['', 'Ingredients', ...list, '', 'Method', 'Mix everything and bake for 30 minutes.'];

  it.each([
    ['3 Ingredient Pancakes', '3 Ingredient Pancakes'],
    ['100 calorie tomato soup', '100 calorie tomato soup'],
    ['3-Zutaten-Kuchen', '3-Zutaten-Kuchen'],
    ['5-minute mug cake', '5-minute mug cake'],
    ['3 Malzemeli Kurabiye', '3 Malzemeli Kurabiye'],
    ['Tomato Soup From “The Old Kitchen Book”', 'Tomato Soup From “The Old Kitchen Book”'],
    ['Dinner tonight\nCreamy Mushroom Orzo', 'Creamy Mushroom Orzo'],
    ['İstek üzerine\nFırında Sebzeli Orzo', 'Fırında Sebzeli Orzo'],
    ['Zitronenkuchen\nEinfach und saftig', 'Zitronenkuchen'],
  ])('is found in %j', (above, title) => expect(read(above, ...recipe).title).toBe(title));

  it('may be one word above the list, below some talk', () => {
    const talk = [
      'Hallo zusammen!',
      'Ich hab das am Sonntag schon mal ausprobiert, sehr lecker.',
      '',
      'Ratatouille',
      '',
    ];
    const dish = ['2 Zucchini', '1 Aubergine', '3 EL Olivenöl', '', 'Alles klein schneiden und 30 Minuten schmoren.'];
    expect(read(...talk, ...dish).title).toBe('Ratatouille');
  });

  it('is not made of an ingredient', () => {
    expect(
      read('3 Eier', '200 g Mehl', '1 Prise Salz', '', 'Zubereitung:', 'Alles verrühren und backen.'),
    ).toMatchObject({
      title: '',
      ingredients: ['3 Eier', '200 g Mehl', '1 Prise Salz'],
    });
  });
});
