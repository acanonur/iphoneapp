import { describe, expect, it } from 'vitest';
import { importAllFromHtml, importFromHtml } from '../src/logic/importRecipe';
import { parseIngredient } from '../src/logic/parseIngredient';
import type { RecipeDraft } from '../src/logic/recipeDraft';

/**
 * Faults found on real recipe pages in December 2026, each as the smallest page
 * that shows it. The pages are made up; only the shape of the fault is real.
 */

const ld = (fields: object, body = '') =>
  `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: 'Dish',
    recipeIngredient: ['2 eggs', '200 g flour'],
    ...fields,
  })}</script></head><body>${body}</body></html>`;

const read = (html: string): RecipeDraft => {
  const draft = importFromHtml(html);
  if (!draft) throw new Error('no recipe read');
  return draft;
};

describe('recipe data written badly', () => {
  it('decodes every letter written as an entity, capitals too', () => {
    const draft = read(
      ld({
        recipeIngredient: ['1 litre s&uuml;t', '2 yemek ka&#351;&#305;&#287;&#305; un'],
        recipeInstructions: 'Mercime&#287;i s&uuml;z&uuml;n. &Uuml;zerine d&ouml;k&uuml;n.',
      }),
    );
    expect(draft.ingredients).toEqual(['1 litre süt', '2 yemek kaşığı un']);
    expect(draft.steps).toEqual(['Mercimeği süzün. Üzerine dökün.']);
  });

  it('splits an ingredient list that is one string with line breaks', () => {
    const recipeIngredient = '4 biber<br>1 soğan<br>2 domates';
    expect(read(ld({ recipeIngredient })).ingredients).toEqual(['4 biber', '1 soğan', '2 domates']);
  });

  it('takes the list from the page when the data runs it together on one line', () => {
    const html = ld(
      {
        recipeIngredient:
          '4 biber 2 bardak su 1 soğan 200-250 gram pirinç 2 domates 3 yemek kaşığı zeytinyağı 1 limon ve biraz tuz',
        recipeInstructions: 'Biberlerin içini temizleyin.',
      },
      `<h2>Malzemeler</h2><ul><li>4 biber</li><li>2 bardak su</li><li>1 soğan</li><li>200-250 gram pirinç</li>
       <li>2 domates</li></ul><h2>Yapılışı</h2><p>Biberlerin içini temizleyin, sonra pirinçle doldurun.</p>`,
    );
    expect(read(html).ingredients).toHaveLength(5);
  });

  it.each([
    [
      'objects of a plugin',
      [
        { ingredient: '1 oz. gin', ingredient_link: '' },
        { ingredient: '1 lemon', ingredient_link: '' },
      ],
      ['1 oz. gin', '1 lemon'],
    ],
    [
      'a list inside the list',
      [['500 gr vişne', '2 lt su', '300 gr şeker']],
      ['500 gr vişne', '2 lt su', '300 gr şeker'],
    ],
    ['an object with numbered keys', { 0: '500 ml Weißwein', 1: '3 EL Zucker' }, ['500 ml Weißwein', '3 EL Zucker']],
    [
      'schema.org PropertyValue',
      [
        { '@type': 'PropertyValue', value: 200, unitText: 'g', name: 'flour' },
        { '@type': 'PropertyValue', value: '1', name: 'egg' },
      ],
      ['200 g flour', '1 egg'],
    ],
  ])('reads ingredients given as %s', (_, recipeIngredient, expected) => {
    expect(read(ld({ recipeIngredient })).ingredients).toEqual(expected);
  });

  it('leaves the names of parts out of the list', () => {
    const recipeIngredient = [
      'Für den Teig:',
      '500 g Mehl',
      'Keki için:',
      '3 yumurta',
      'For the cream cheese frosting',
      '200 g cream cheese',
      'Zum Bestreichen',
      '1 Eigelb',
    ];
    expect(read(ld({ recipeIngredient })).ingredients).toEqual([
      '500 g Mehl',
      '3 yumurta',
      '200 g cream cheese',
      '1 Eigelb',
    ]);
  });

  it('keeps what has no amount and says what it is for', () => {
    const recipeIngredient = [
      '500 g un',
      'Un, tezgah için',
      'Kızartmak için sıvı yağ',
      'Yağ kızartmak için',
      'Für die Form etwas Butter',
      'Butter für die Form',
      'Zum Bestreuen etwas Puderzucker',
      'For the pan, a little oil',
      'Salt for the water',
    ];
    expect(read(ld({ recipeIngredient })).ingredients).toEqual(recipeIngredient);
  });

  it('takes a method without a list of ingredients', () => {
    const recipeInstructions = ['Das Wasser aufkochen.', 'Den Tee 5 Minuten ziehen lassen.'];
    expect(read(ld({ recipeIngredient: [], recipeInstructions }))).toMatchObject({
      ingredients: [],
      steps: recipeInstructions,
    });
  });

  it('opens a section whose steps are one piece of HTML', () => {
    const recipeInstructions = [
      { '@type': 'HowToSection', name: 'Teig', text: '<ol><li>Mehl sieben.</li><li>Kneten.</li></ol>' },
    ];
    expect(read(ld({ recipeInstructions })).steps).toEqual(['Mehl sieben.', 'Kneten.']);
  });

  it('decodes letters that were encoded twice', () => {
    const recipeInstructions = ['Mercime&amp;#287;i s&amp;uuml;z&amp;uuml;n.', 'Tuz &amp; karabiber ekleyin.'];
    expect(read(ld({ recipeInstructions })).steps).toEqual(['Mercimeği süzün.', 'Tuz & karabiber ekleyin.']);
  });

  it('cuts the rest of a broken tag off a step', () => {
    const recipeInstructions = [
      'Mehl sieben.',
      'step-2&#8243; style=&#8220;border: 0px;font-size: 18px&#8220;>2. Streusel kneten.',
    ];
    expect(read(ld({ recipeInstructions })).steps).toEqual(['Mehl sieben.', 'Streusel kneten.']);
  });

  it('keeps a tip as a note, not as a step', () => {
    const recipeInstructions = [
      { '@type': 'HowToStep', text: 'Bake.' },
      { '@type': 'HowToTip', text: 'Use a dark pan.' },
    ];
    expect(read(ld({ recipeInstructions }))).toMatchObject({ steps: ['Bake.'], notes: 'Use a dark pan.' });
  });

  it('drops the closing wish', () => {
    const recipeInstructions = [
      { '@type': 'HowToStep', text: 'Fırınlayın.' },
      { '@type': 'HowToStep', text: 'Afiyet olsun!' },
    ];
    expect(read(ld({ recipeInstructions })).steps).toEqual(['Fırınlayın.']);
  });
});

describe('times', () => {
  it.each([
    ['in words', { prepTime: '20 minutes', cookTime: '1 hour 20 minutes' }, [20, 80]],
    ['in Turkish words', { prepTime: '30 dk', cookTime: '1 saat' }, [30, 60]],
    ['with years and months of zero', { prepTime: 'P0Y0M0DT0H4M0S', cookTime: 'P0Y0M0DT0H5M0.000S' }, [4, 5]],
    ['with the preparation missing but the total given', { cookTime: 'PT15M', totalTime: 'PT35M' }, [20, 15]],
    ['with broken numbers', { prepTime: '1/2 hour', cookTime: '1-1/2 hours' }, [30, 90]],
    ['as on a clock', { prepTime: '0:20', cookTime: '1:30' }, [20, 90]],
    ['as bare minutes', { prepTime: '20', cookTime: 90 }, [20, 90]],
    ['with the last letter missing', { prepTime: 'PT20M', cookTime: 'PT1H30' }, [20, 90]],
  ])('reads them %s', (_, fields, expected) => {
    const draft = read(ld(fields));
    expect([draft.prepMinutes, draft.cookMinutes]).toEqual(expected);
  });

  it.each([
    ['Vorbereitungszeit: 20 Min.<br>Garzeit: 1:15 Std.', [20, 75]],
    ['Prep: 10 min. Bake: 1-1/2 hours', [10, 90]],
    ['Prep time: 15 minutes minutes<br>Cook time: 1 hour hour 30 minutes minutes', [15, 90]],
    ['Prep time: 0:15<br>Cook time: an hour', [15, 60]],
    ['Vorbereitung: eine halbe Stunde<br>Backzeit: eine Stunde', [30, 60]],
    ['Hazırlama: 10 dk Pişirme: 40 dk', [10, 40]],
    ['10 dk hazırlık 40 dk pişirme', [10, 40]],
    ['Hazırlık süresi: yarım saat<br>Pişirme süresi: 1 buçuk saat', [30, 90]],
    ['Active Time 25 minutes<br>Total Time 2 1/2 hours', [25, 125]],
  ])('reads them from the page: %s', (times, expected) => {
    const draft = read(
      `<h1>Dish</h1><p>${times}</p><h2>Ingredients</h2><ul><li>500 g flour</li><li>2 eggs</li><li>1 l milk</li></ul>
       <h2>Method</h2><p>Mix everything, pour it into a tin and bake it until it is golden.</p>`,
    );
    expect([draft.prepMinutes, draft.cookMinutes]).toEqual(expected);
  });
});

describe('pages with mistakes in their HTML', () => {
  const list = (items: string) =>
    `<h1>Kuchen</h1><h2>Zutaten</h2><ul>${items}</ul><h2>Zubereitung</h2><p>Alles verrühren und 40 Minuten backen.</p>`;
  const given = '<li>200 g Mehl</li><li>2 Eier</li><li>100 g Zucker</li>';
  const lines = ['200 g Mehl', '2 Eier', '100 g Zucker'];

  it('skips comments, whatever is in them', () => {
    const html = list(
      `<!-- <li>5 kg Salz</li> --><li>200 g Mehl</li><!--> <li>2 Eier</li><!-- a > b --><li>100 g Zucker</li>`,
    );
    expect(read(html).ingredients).toEqual(lines);
    // One without an end hides the rest of the page, as it does in a browser.
    expect(read(`${list(given)}<!-- <h2>Zutaten</h2>`).ingredients).toEqual(lines);
  });

  it('closes a tag with a stray quote in it', () => {
    expect(read(list(given.replace('<li>', '<li class="first"">').replace('<li>', "<li don't>"))).ingredients).toEqual(
      lines,
    );
    expect(read(list(given.replace('<li>', '<li title="a > b" data-x=\'"\'>'))).ingredients).toEqual(lines);
  });

  it('breaks the line at </br>, and joins what a soft hyphen may part', () => {
    const html =
      '<h1>Apfel&shy;kuchen</h1><h2>Zu&shy;taten</h2><p>200 g Mehl</br>2 Eier</br>100 g Zucker</p><h2>Zubereitung</h2><p>Alles verrühren und 40 Mi\u00ADnuten backen.</p>';
    expect(read(html)).toMatchObject({
      title: 'Apfelkuchen',
      ingredients: lines,
      steps: ['Alles verrühren und 40 Minuten backen.'],
    });
  });

  it('finds the page behind a head that is never closed', () => {
    expect(read(`<html><head><title>Kuchen</title><meta charset="utf-8">${list(given)}`).ingredients).toEqual(lines);
  });

  it('reads the fractions and spaces that have names', () => {
    const html = list('<li>&frac34; TL&nbsp;Salz</li><li>&frac38;&thinsp;l Milch</li><li>1&ensp;Ei</li>');
    expect(read(html).ingredients).toEqual(['¾ TL Salz', '⅜ l Milch', '1 Ei']);
  });

  it('gets through any page in no time', () => {
    const many = (piece: string, times = 20_000) => `<h1>x</h1>${piece.repeat(times)}`;
    for (const html of [
      many('<div>'),
      many('<ul><li>'),
      many('<div class="a" '),
      many('<p x=" '),
      many('<!-- x '),
      many('<'),
      many('<script type="application/ld+json">{'),
    ]) {
      const start = Date.now();
      expect(importAllFromHtml(html), html.slice(0, 40)).toEqual([]);
      expect(Date.now() - start, html.slice(0, 40)).toBeLessThan(2000);
    }
  });
});

describe('recipe data in the tags of the page', () => {
  it('reads microdata', () => {
    const draft = read(
      `<div itemscope itemtype="http://schema.org/Recipe"><h1 itemprop="name">Kısır</h1>
       <span itemprop="recipeYield">4 kişilik</span>
       <ul><li itemprop="recipeIngredient">250 g bulgur</li><li itemprop="recipeIngredient">1 limon</li></ul>
       <div itemprop="recipeInstructions"><p>Bulguru ıslatın.</p><p>Karıştırın.</p></div></div>`,
    );
    expect(draft).toMatchObject({
      title: 'Kısır',
      servings: 4,
      ingredients: ['250 g bulgur', '1 limon'],
      steps: ['Bulguru ıslatın.', 'Karıştırın.'],
    });
  });

  it.each([
    [
      'RDFa',
      `<div vocab="https://schema.org/" typeof="Recipe"><h1 property="name">Toast</h1>
       <p property="recipeIngredient">2 slices bread</p><p property="recipeIngredient">1 egg</p>
       <div property="recipeInstructions"><p>Fry it.</p></div></div>`,
    ],
    [
      'the h-recipe microformat',
      `<div class="h-recipe"><h1 class="p-name">Toast</h1><p class="p-ingredient">2 slices bread</p>
       <p class="p-ingredient">1 egg</p><div class="e-instructions"><p>Fry it.</p></div></div>`,
    ],
  ])('reads %s', (_, html) => {
    expect(read(html)).toMatchObject({ title: 'Toast', ingredients: ['2 slices bread', '1 egg'], steps: ['Fry it.'] });
  });
});

describe('pages without recipe data', () => {
  it.each([
    [
      'English',
      `<h1>Pancakes</h1><p>My favourite breakfast, every Sunday.</p><h2>Ingredients</h2>
       <ul><li>200 g flour</li><li>2 eggs</li><li>salt</li></ul><h2>Method</h2>
       <ol><li>Whisk everything until it is smooth.</li><li>Fry in a hot pan on both sides.</li></ol>
       <h2>Related recipes</h2><p>Waffles are just as good on a Sunday morning.</p>`,
      'Pancakes',
    ],
    [
      'German',
      `<h1>Pfannkuchen</h1><p><b>Zutaten für 4 Personen:</b></p><p>200 g Mehl<br>2 Eier<br>1 Prise Salz</p>
       <p><b>Zubereitung:</b></p><p>Alles zu einem glatten Teig verrühren.</p>
       <p>In der heißen Pfanne von beiden Seiten backen.</p><p>Guten Appetit!</p>`,
      'Pfannkuchen',
    ],
    [
      'Turkish',
      `<h1>Krep Tarifi</h1><h3>Krep İçin Malzemeler</h3><ul><li>2 yumurta</li><li>1 çay bardağı süt</li><li>Tuz</li></ul>
       <h3>Krep Nasıl Yapılır?</h3><p>Yumurta ve sütü çırpın, unu azar azar ekleyin.</p>
       <p>Tavada arkalı önlü pişirin.</p><p>Afiyet olsun.</p>`,
      'Krep',
    ],
  ])('reads %s ones by their headings', (_, html, title) => {
    const draft = read(html);
    expect([draft.title, draft.ingredients.length, draft.steps.length]).toEqual([title, 3, 2]);
  });

  it('knows for how many people, when the heading says so', () => {
    const html =
      '<h1>Suppe</h1><h2>Zutaten für 4 Personen</h2><ul><li>1 l Brühe</li><li>2 Eier</li></ul><h2>Zubereitung</h2><p>Die Brühe aufkochen und die Eier einrühren.</p>';
    expect(read(html).servings).toBe(4);
    expect(read(html.replace(' für 4 Personen', '')).servings).toBeNull();
  });

  it('finds every recipe of a page with several', () => {
    const one = (name: string, main: string) =>
      `<h2>${name}</h2><h3>Zutaten</h3><ul><li>500 g ${main}</li><li>1 Zwiebel</li><li>2 EL Öl</li></ul>
       <h3>Zubereitung</h3><p>${main} waschen, schneiden und mit der Zwiebel im Öl braten.</p>`;
    const html = `<body>${one('Bratkartoffeln', 'Kartoffeln')}${one('Pilzpfanne', 'Pilze')}</body>`;
    expect(importAllFromHtml(html).map((d) => [d.title, d.ingredients.length])).toEqual([
      ['Bratkartoffeln', 3],
      ['Pilzpfanne', 3],
    ]);
  });

  /** Three ingredients, then the steps as given. */
  const dough = (after: string) =>
    `<h1>Hefezopf</h1><h2>Zutaten</h2><ul><li>500 g Mehl</li><li>1 Würfel Hefe</li><li>250 ml Milch</li></ul>${after}`;
  const first = 'Mehl, Hefe und Milch verkneten und eine Stunde gehen lassen.';

  it.each([
    ['Tip the flour into a bowl and rub in the butter with your fingers.'],
    ['Teilen Sie den Teig in drei Stränge und flechten Sie einen Zopf.'],
    ['Weitere 10 Minuten backen, bis der Zopf schön goldbraun ist.'],
    ['Diğer taraftan kıymayı soğan ve baharatla güzelce yoğurun.'],
    ['Paylaştırdığınız hamuru unlu tezgahta tek tek yuvarlayın.'],
  ])('knows a step by its sentence, though its first word can also close a recipe: %s', (step) => {
    const last = 'Bei 180 Grad 20 Minuten backen und danach auskühlen lassen.';
    expect(read(dough(`<h2>Zubereitung</h2><p>${first}</p><p>${step}</p><p>${last}</p>`)).steps).toEqual([
      first,
      step,
      last,
    ]);
  });

  it.each([
    ['Tipp: Mit Hagelzucker bestreuen.'],
    ['Teilen'],
    ['Weitere Rezepte'],
    ['Diğer Tarifler'],
    ['Tip: use a dark pan.'],
    ['Share or save this'],
    ['Paylaş'],
    ['X-Soft E-Ticaret Sistemleriyle Hazırlanmıştır.'],
  ])('ends at "%s"', (end) => {
    const more = 'Noch viel mehr Gebäck gibt es auf dieser Seite für Sie zu entdecken.';
    expect(read(dough(`<h2>Zubereitung</h2><p>${first}</p><p>${end}</p><p>${more}</p>`)).steps).toEqual([first]);
  });

  it('takes the number off a step, but never half of an amount', () => {
    const texts = [
      '1. ' + first,
      '1.5 Liter Wasser in einem großen Topf langsam zum Kochen bringen.',
      '10 - 15 Minuten abkühlen lassen.',
      '4- 6 Scheiben abschneiden und mit Butter bestreichen.',
    ];
    const draft = read(dough(`<h2>Zubereitung</h2>${texts.map((text) => `<p>${text}</p>`).join('')}`));
    expect(draft.steps).toEqual([first, texts[1], texts[2], '6 Scheiben abschneiden und mit Butter bestreichen.']);
  });

  it('does not lose the baking behind a note', () => {
    const note = 'Hinweis: Den Zopf vorher einschneiden.';
    const draft = read(
      dough(`<h2>Zubereitung</h2><p>${first}</p><p>${note}</p><p>Bei 180 Grad 20 Minuten backen.</p>`),
    );
    expect(draft).toMatchObject({ steps: [first, 'Bei 180 Grad 20 Minuten backen.'], notes: note });
  });

  it('follows "Schritt 1", "Schritt 2" through boxes of their own', () => {
    const texts = [
      'Die Sahne eine Stunde bei niedriger Hitze köcheln lassen.',
      'Die Sahne unter die Eigelbe rühren.',
      'Abfüllen.',
    ];
    const box = (text: string, n: number) =>
      `<div><div><div><div><h2>Schritt ${n + 1} – Weiter</h2></div></div></div><div><div><p>${text}</p></div></div></div>`;
    const html = `<div><div>${texts.map(box).join('')}</div></div><h2>Nur bei uns</h2><p>Entdecken Sie die Geräte für Ihre neue Küche.</p>`;
    expect(read(dough(html)).steps).toEqual(texts);
  });

  it.each([['Rotwein erhitzen.'], ['2 EL Zucker zusammen mit 1 Zimtstange im Topf langsam erwärmen.']])(
    'starts a list of steps at its first item: %s',
    (item) => {
      const html = `<div>Für die Zubereitung musst du kein Winzer sein, sie ist spielend leicht gemacht.</div><ul><li>${item}</li>
       <li>Den Saft der Orangen auspressen und alles zum Rotwein in den Topf geben.</li><li>Ziehen, aber nicht kochen lassen.</li></ul>`;
      expect(read(dough(html)).steps[0]).toBe(item);
    },
  );

  it.each([
    ['Vişneli Limonata Yapımı'],
    ['Limonata Nasıl Yapılır?'],
    ['Vişneli Limonata'],
    ['2- Evde Limonata Yapımı: (2 Kişilik)'],
  ])('stops where the next dish begins: %s', (title) => {
    const dish = (heading: string, about: string, steps: string) =>
      `<h3>${heading}</h3>${about}<p><b>Malzemeler</b></p><ul><li>500 gr vişne</li><li>1 su bardağı şeker</li><li>2 litre su</li></ul>${steps}`;
    const about = '<p>Limonata, sıcak yaz günlerinde serinletici bir içecek olarak çok sevilir.</p>';
    const [one, two, three] = [
      'Vişneleri yıkayıp şekerle bir tencereye alın.',
      'Suyu ekleyip orta ateşte on dakika kaynatın, sonra süzün.',
      'Vişneleri ve limon suyunu blenderdan geçirip süzün.',
    ];
    for (const heading of ['', '<p><b>Hazırlanışı</b></p>']) {
      const html = `<h1>İçecekler</h1>${dish('Vişne Şerbeti Tarifi', '', `${heading}<p>${one}</p><p>${two}</p>`)}${dish(title, about, `<p>${three}</p>`)}`;
      expect(importAllFromHtml(html).map((draft) => draft.steps)).toEqual([[one, two], [three]]);
    }
  });

  it('gives each of several dishes its own name, without its number', () => {
    const one = (n: number, name: string) =>
      `<h2>${n}. ${name}</h2><p><b>Ingredients</b></p><ul><li>2 oz whiskey</li><li>1 oz cream</li><li>4 oz coffee</li></ul>
       <p>Pour the coffee over the ${name} glass and float the cream on top of it.</p>`;
    const html = `<title>Coffee Cocktails</title><h1>Coffee Cocktails</h1>${one(1, 'Irish Coffee')}${one(2, 'Italian Coffee')}`;
    expect(importAllFromHtml(html).map((draft) => draft.title)).toEqual(['Irish Coffee', 'Italian Coffee']);
  });

  it('keeps a part with steps of its own in the dish above it', () => {
    const html = `<h1>Date Cookies</h1><h2>Ingredients</h2><ul><li>2 cups flour</li><li>1 cup sugar</li><li>2 eggs</li></ul>
       <h2>Directions</h2><p>Mix the flour with the sugar and the eggs and chill the dough.</p>
       <h2>Filling</h2><h3>Ingredients</h3><ul><li>1 cup dates</li><li>1/2 cup water</li><li>1/4 cup sugar</li></ul>
       <h3>Directions</h3><p>Cook the dates with the water and the sugar until the filling thickens.</p>`;
    expect(importAllFromHtml(html).map((d) => [d.title, d.ingredients.length, d.steps.length])).toEqual([
      ['Date Cookies', 6, 2],
    ]);
  });

  it('takes what a part needs without amounts', () => {
    const lines = [
      '2 su bardağı mercimek',
      '1 su bardağı ince bulgur',
      '2 yemek kaşığı salça',
      'Servis için:',
      'Limon',
      'Marul yaprakları',
    ];
    const html = `<h1>Köfte</h1><div>Malzemeler</div>${lines.map((line) => `<div>${line}</div>`).join('')}
       <h3>Yapılışı</h3><p>Mercimeği yumuşayana kadar haşlayın ve bulguru ekleyip kapağını kapatın.</p>`;
    expect(read(html).ingredients).toEqual(lines.filter((line) => line !== 'Servis için:'));
  });

  it('begins below "How to prepare …" even when that is a plain line after some advice', () => {
    const step = 'Fill a shaker with ice and add the vodka, the liqueur and the espresso.';
    const html = `<h1>Espresso Martini</h1><p>Ingredients</p><p>50 ml vodka</p><p>25 ml coffee liqueur</p><p>1 espresso</p>
       <p>Fresh espresso is recommended because it gives the cocktail more depth and helps to create the classic foamy top.</p>
       <div>How to prepare Espresso Martini</div><p>${step}</p>`;
    expect(read(html).steps).toEqual([step]);
  });

  it('does not take a "Skip to ingredients" button for the heading', () => {
    const buttons = [
      'Skip to ingredients',
      'Alternatives',
      'Complete the dish',
      'Classic guacamole',
      'How to make cauliflower rice',
      'We made this recipe with tomatoes from a very good tin, as you can taste.',
    ];
    const recipe = [
      'Ingredients',
      '1 large onion',
      '500 g lean minced beef',
      '2 garlic cloves',
      'Method',
      'Fry the onion and the beef until the meat is brown all over.',
    ];
    const html = `<h1>Chilli</h1>${[...buttons, ...recipe].map((line) => `<div>${line}</div>`).join('')}`;
    expect(importAllFromHtml(html).map((d) => [d.ingredients.length, d.steps.length])).toEqual([[3, 1]]);
  });

  it('reads the amount of what the cook may leave out', () => {
    expect(parseIngredient('ggf. 3 EL Zucker')).toEqual({ qty: 3, unit: 'tbsp', name: 'Zucker', note: 'ggf.' });
    expect(parseIngredient('optional: 1 TL Zimt')).toEqual({ qty: 1, unit: 'tsp', name: 'Zimt', note: 'optional' });
    expect(parseIngredient('optional: Vanilleschote')).toEqual({
      qty: null,
      unit: null,
      name: 'optional: Vanilleschote',
    });
  });

  it('finds nothing where there is no recipe', () => {
    const news =
      '<h1>Nachrichten</h1><p>12 Menschen kamen zur Sitzung am 3. Mai.</p><ul><li>1. Wetter</li><li>2. Verkehr</li><li>3. Sport</li></ul>';
    expect(importFromHtml(news)).toBeNull();
    expect(importFromHtml('')).toBeNull();
  });
});
