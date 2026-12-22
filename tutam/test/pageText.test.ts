import { describe, expect, it, vi } from 'vitest';
import { importAllFromHtml } from '../src/logic/importRecipe';
import * as pageText from '../src/logic/page/text';

/**
 * Pages without recipe data, where the text is all there is. Every page here is made up; each stands for a way of
 * writing that a real one had.
 */

const li = (...items: string[]) => `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const ol = (...items: string[]) => `<ol>${items.map((x) => `<li>${x}</li>`).join('')}</ol>`;
const p = (...items: string[]) => items.map((x) => `<p>${x}</p>`).join('');
const table = (...rows: string[][]) =>
  `<table>${rows.map((cells) => `<tr>${cells.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table>`;
const page = (title: string, body: string) =>
  `<html><head><title>${title}</title></head><body><article><h1>${title}</h1>${body}</article></body></html>`;
const read = (html: string) => {
  const drafts = importAllFromHtml(html);
  expect(drafts).toHaveLength(1);
  return drafts[0]!;
};

const KNEAD = 'Mehl, Wasser und Salz in einer großen Schüssel zu einem glatten Teig verkneten.';
const BAKE = 'Den Teig eine Stunde ruhen lassen und danach im heißen Ofen goldbraun backen.';
const YOGUR = 'Unu, tuzu ve suyu geniş bir kapta karıştırıp yumuşak bir hamur yoğurun.';
const PISIR = 'Hamuru yirmi dakika dinlendirin, sonra ince ince açıp tavada pişirin.';
const MIX = 'Mix the flour, the water and the salt in a large bowl until the dough is smooth.';
const REST = 'Let the dough rest for an hour, then bake it in a hot oven until it is golden.';

describe('the list on a page', () => {
  it('needs no amounts when the method stands right below it', () => {
    const toast = ['Tost ekmeği', 'Kaşar peyniri', 'Domates', 'Tereyağı'];
    const steps = ['Ekmeklerin arasına peyniri ve domatesi koyun.', 'Tereyağını sürüp kızarana kadar pişirin.'];
    const draft = read(page('Kaşarlı tost', `<h2>Malzemeler</h2>${li(...toast)}<h2>Yapılışı</h2>${p(...steps)}`));
    expect(draft.ingredients).toEqual(toast);
    expect(draft.steps).toEqual(steps);
  });

  it('goes on behind the plain name of a part', () => {
    const draft = read(
      page(
        'Roggenbrot',
        `<h2>Zutaten</h2><p>Grundsauer</p>${li('100 g Roggenmehl', '100 g Wasser', '10 g Anstellgut')}
         <p>Vollsauer</p>${li('200 g Grundsauer', '150 g Roggenmehl')}
         <p>Teig</p>${li('300 g Weizenmehl', '10 g Salz')}<h2>Zubereitung</h2>${p(KNEAD, BAKE)}`,
      ),
    );
    expect(draft.ingredients).toHaveLength(7);
    expect(draft.steps).toEqual([KNEAD, BAKE]);
  });

  it('knows "The glaze" and "(iç malzeme)" for names of parts', () => {
    const buns = `<p>500 g flour<br>300 ml milk</p><p>The cross<br>60 g flour</p><p>The glaze<br>2 tbsp jam</p>`;
    expect(read(page('Buns', `<h2>Ingredients</h2>${buns}<h2>Method</h2>${p(MIX, REST)}`)).ingredients).toEqual([
      '500 g flour',
      '300 ml milk',
      '60 g flour',
      '2 tbsp jam',
    ]);
    const borek = '4 su bardağı un<br>1 yumurta<br>(iç malzeme)<br>2 demet ıspanak<br>1 soğan';
    expect(
      read(page('Ispanaklı börek', `<h2>Malzemeler</h2><p>${borek}</p><h2>Yapılışı</h2>${p(YOGUR, PISIR)}`))
        .ingredients,
    ).toEqual(['4 su bardağı un', '1 yumurta', '2 demet ıspanak', '1 soğan']);
  });

  it('leaves out how many it makes, and how big the cup is', () => {
    const cookies = li('Für ca. 20 Plätzchen:', '200 g Mehl', '100 g Butter', '3 Eier');
    expect(read(page('Plätzchen', `<h2>Zutaten</h2>${cookies}<h2>Zubereitung</h2>${p(KNEAD, BAKE)}`))).toMatchObject({
      servings: 20,
      ingredients: ['200 g Mehl', '100 g Butter', '3 Eier'],
    });
    const asure = li('1 bardak=200ml', '2 bardak buğday', '1 bardak nohut', 'düdüklü tencere= 8lt');
    expect(read(page('Aşure', `<h2>Malzemeler</h2>${asure}<h2>Yapılışı</h2>${p(YOGUR, PISIR)}`)).ingredients).toEqual([
      '2 bardak buğday',
      '1 bardak nohut',
    ]);
  });

  it('is taken apart when it is one paragraph', () => {
    const draft = read(
      page(
        'Semmelknödel',
        `<h2>Zutaten</h2><p>Man nehme 200 Gramm Semmelwürfel, 100 Gramm Mehl, 2 Eier, 1 Zwiebel</p>
         <h2>Zubereitung</h2>${p(KNEAD, BAKE)}`,
      ),
    );
    expect(draft.ingredients).toEqual(['200 Gramm Semmelwürfel', '100 Gramm Mehl', '2 Eier', '1 Zwiebel']);
  });

  it('reads tables: shares of the flour, an amount said twice, a plural in brackets', () => {
    const method = `<h2>Zubereitung</h2>${p(KNEAD, BAKE)}`;
    const bread = table(['Weizenmehl', '100 %', '500 g'], ['Wasser', '65 %', '325 g'], ['Salz', '2 %', '10 g']);
    expect(read(page('Weizenbrot', `<h2>Zutaten</h2>${bread}${method}`)).ingredients).toEqual([
      '500 g Weizenmehl',
      '325 g Wasser',
      '10 g Salz',
    ]);
    const twice = table(['Kabak', '4 adet/900 gr'], ['Pirinç', '1 kase/250 gr'], ['Tuz', '1 tatlı kaşığı']);
    expect(
      read(page('Karnıyarık', `<h2>Malzemeler</h2>${twice}<h2>Yapılışı</h2>${p(YOGUR, PISIR)}`)).ingredients,
    ).toEqual(['4 adet (900 gr) Kabak', '1 kase (250 gr) Pirinç', '1 tatlı kaşığı Tuz']);
    const many = table(['1 Zehe(n)', 'Knoblauch'], ['2 mittelgroße(n)', 'Zwiebel(n)'], ['300 g', 'Mehl']);
    expect(read(page('Zwiebelbrot', `<h2>Zutaten</h2>${many}${method}`)).ingredients).toHaveLength(3);
  });

  it('puts a space between words that only a tag keeps apart', () => {
    const flour = '<span>80 gr Ince Un</span><i><em>Çok Amaçlı Un</em></i>';
    const draft = read(
      page('Börek', `<h2>Malzemeler</h2>${li(flour, '2 yumurta')}<h2>Yapılışı</h2>${p(YOGUR, PISIR)}`),
    );
    expect(draft.ingredients).toEqual(['80 gr Ince Un Çok Amaçlı Un', '2 yumurta']);
  });

  it('keeps the lines of a text typed into <pre>, and joins those cut at a fixed width', () => {
    const long =
      'Mehl, Eier und Zucker in einer großen Schüssel verrühren und den Teig in eine gefettete Form für einen Kasten füllen.';
    const list = ['200 g Mehl', '3 Eier', '150 g Zucker'];
    const typed = ['Zutaten', ...list, '', 'Zubereitung'];
    expect(read(page('Rührkuchen', `<pre>${[...typed, long, BAKE].join('\n')}</pre>`))).toMatchObject({
      ingredients: list,
      steps: [long, BAKE],
    });
    const cut = [
      'Mehl, Eier und Zucker in einer großen Schüssel verrühren und den',
      'Teig in eine gefettete Form füllen.',
      'Backen.',
    ];
    expect(read(page('Rührkuchen', `<pre>${[...typed, ...cut].join('\n')}</pre>`)).steps).toEqual([
      `${cut[0]} ${cut[1]}`,
      cut[2],
    ]);
  });
});

describe('the method on a page', () => {
  const list = `<h2>Ingredients</h2>${li('500 g flour', '300 ml milk', '1 egg')}`;
  const malzeme = `<h2>Malzemeler</h2>${li('2 su bardağı irmik', '1 su bardağı şeker', '100 g tereyağı')}`;

  it('goes on behind a button of the site and behind the question about a part', () => {
    const steps = [
      'İrmiği tereyağında kısık ateşte rengi dönene kadar kavurun.',
      'Şekeri sıcak suda eritip yavaş yavaş irmiğin üzerine dökün.',
      'Kapağını kapatıp suyunu çekene kadar pişirin ve ılık servis edin.',
    ];
    const boxes = steps.map((step) => `<div><p>${step}</p><a href="#">Pinterest</a></div>`).join('');
    expect(read(page('Helva', `${malzeme}<h2>Yapılışı</h2>${boxes}`)).steps).toEqual(steps);
    const asked = `<p><b>Yapılışı</b></p>${p(steps[0]!)}<h2>Helvanın Şerbeti Nasıl Hazırlanır?</h2>${p(steps[1]!, steps[2]!)}`;
    expect(read(page('Helva', `${malzeme}${asked}`)).steps).toEqual(steps);
  });

  it('goes on behind small headings inside it, and ends at "How to store"', () => {
    const steps = [
      'Mix the flour, the milk and the egg until you have a soft dough.',
      'Cover the bowl and leave it in a warm place for an hour.',
      'Shape the buns and bake them for twenty minutes until golden.',
    ];
    const names = ['Make the dough', 'First rise', 'Bake'];
    const parts = (tag: string) => steps.map((step, i) => `<${tag}>${names[i]}</${tag}><p>${step}</p>`).join('');
    for (const tag of ['h3', 'h4'])
      expect(
        read(page('Buns', `${list}<h2>Method</h2>${parts(tag)}<h3>How to store</h3><p>Two days in a tin.</p>`)).steps,
      ).toEqual(steps);
  });

  it('reads two short methods, each under a heading of its own', () => {
    const body = `<h2>Hamurun yapılışı</h2>${p('Unu eleyin.', 'Yumurtayı ekleyip yoğurun.')}
      <h2>Kremanın yapılışı</h2>${p('Kremayı çırpın.', 'Hamurun üzerine sürün.')}`;
    const foods = li('2 su bardağı un', '3 yumurta', '1 paket krema');
    expect(read(page('Pasta', `<h2>Malzemeler</h2>${foods}${body}`)).steps).toEqual([
      'Unu eleyin.',
      'Yumurtayı ekleyip yoğurun.',
      'Kremayı çırpın.',
      'Hamurun üzerine sürün.',
    ]);
  });

  it('keeps a sentence that ends in a colon', () => {
    const options = 'You can finish the loaves in two ways:';
    const steps = [MIX, options, 'Leave the buns in a warm place for two hours.', REST];
    expect(read(page('Buns', `${list}<h2>Method</h2>${p(...steps)}`)).steps).toEqual(steps);
  });

  it('reads steps whose numbers have no dot', () => {
    const numbered = p('1 Preheat the pan.', '2 Beat the egg with the milk.', '3 Stir in the flour.', '4 Fry them.');
    expect(read(page('Pancakes', `${list}<h2>Method</h2>${numbered}`))).toMatchObject({
      ingredients: ['500 g flour', '300 ml milk', '1 egg'],
      steps: ['Preheat the pan.', 'Beat the egg with the milk.', 'Stir in the flour.', 'Fry them.'],
    });
  });

  it('ends before credits, invitations and rows of links', () => {
    const credits = [
      'Photo by Ann Other',
      'This recipe featured in issue 142 of our magazine.',
      'Join us and stay up to date',
    ];
    expect(read(page('Tea cakes', `${list}<h2>Method</h2>${p(MIX, REST, ...credits)}`)).steps).toEqual([MIX, REST]);
    const tags = ['Deutsch', 'Essen', 'Hausmannskost'].map((x) => `<a rel="tag" href="#">${x}</a>`).join(' ');
    const share = li('<a href="#">Link abrufen</a>', '<a href="#">E-Mail</a>', '<a href="#">Pinterest</a>');
    const salad = '<p>500 g Kartoffeln<br>1 Zwiebel<br>3 EL Öl</p>';
    const steps = [
      'Die Kartoffeln kochen, schälen und noch warm in dünne Scheiben schneiden.',
      'Zwiebel und Öl verrühren und über den Salat geben, dann eine Stunde ziehen lassen.',
    ];
    expect(read(page('Kartoffelsalat', `${salad}${p(...steps)}<div>${tags}</div>${share}`)).steps).toEqual(steps);
  });

  it('is read from lines without tags of their own, whatever is linked in or below them', () => {
    const link = '<a href="/x">besten Schokoladenglasur der Welt aus nur drei Zutaten</a>';
    const list = '<ul><li>200 g Mehl</li><li>3 Eier</li><li>150 g Zucker</li></ul>';
    const steps = `1. Mehl und Zucker mischen.<br>2. Die Eier unterrühren.<br>3. 40 Minuten backen.<br>4. Mit der ${link} bestreichen.`;
    expect(
      importAllFromHtml(page('Kirschkuchen', `<h2>Zutaten</h2>${list}<h2>Zubereitung</h2><p>${steps}</p>`))[0]?.steps,
    ).toHaveLength(4);
    const lines = `<b>Zutaten:</b><br>200 g Mehl<br>3 Eier<br>150 g Zucker<br><br><b>Zubereitung:</b><br>Mehl und Zucker mischen.<br>Die Eier unterrühren.<br>40 Minuten bei 180 Grad backen.<br><br>`;
    expect(importAllFromHtml(page('Kirschkuchen', `<div>${lines}${link}</div>`))[0]).toMatchObject({
      ingredients: ['200 g Mehl', '3 Eier', '150 g Zucker'],
      steps: ['Mehl und Zucker mischen.', 'Die Eier unterrühren.', '40 Minuten bei 180 Grad backen.'],
    });
  });

  it('cuts the wish off the last step, and keeps the talk behind it as a note', () => {
    const last = 'Hamuru açıp içine kıymayı koyun ve kızgın yağda kızartın.';
    const talk = 'Bu tarifi bana babaannem öğretmişti, her bayram sabahı birlikte yapardık.';
    const foods = li('4 su bardağı un', '250 g kıyma', '1 soğan');
    const draft = read(
      page('Çiğ börek', `<h2>Malzemeler</h2>${foods}<h2>Yapılışı</h2>${p(YOGUR, `${last} Afiyet olsun!`, talk)}`),
    );
    expect(draft.steps).toEqual([YOGUR, last]);
    expect(draft.notes).toContain(talk);
  });

  it('goes on behind a wish that stands in the middle of it', () => {
    const steps = [
      'Kremayı çırpıp dolaba koyun. Afiyet olsun!',
      'Hamuru açıp kalıba yayın.',
      'Üzerine kremayı sürüp düzeltin.',
      'Dolapta iki saat bekletip dilimleyin.',
    ];
    const foods = li('2 su bardağı un', '3 yumurta', '1 paket krema');
    expect(read(page('Kremalı Tart', `<h2>Malzemeler</h2>${foods}<h2>Yapılışı</h2>${p(...steps)}`)).steps).toEqual([
      'Kremayı çırpıp dolaba koyun.',
      ...steps.slice(1),
    ]);
  });

  it('is enough without a list: the cook writes that in the form', () => {
    const steps = [
      'Das Fleisch waschen, salzen und mit Knoblauch einreiben.',
      'Das Fleisch im heißen Ofen zwei Stunden braten und dabei immer wieder mit dem Saft begießen.',
      'Zum Schluss das Kraut mit Kümmel weich kochen und zum Fleisch servieren.',
    ];
    const draft = read(page('Bratl mit Kraut', p(`Zubereitung Bratl: ${steps[0]}`, steps[1]!, steps[2]!)));
    expect(draft).toMatchObject({ title: 'Bratl mit Kraut', ingredients: [], steps });
  });

  it('gives up the list that stands in front of it in the same paragraph', () => {
    const told =
      '1 lt. süt, salep 4-5 gr, şeker 40 gr, bir çimdik tuz. Salep, şeker ve tuz kuru bir kapta karıştırılır. ' +
      'Süt kaynayınca karışım yavaş yavaş eklenir ve on dakika pişirilir, sonra fincana koyup servis edin.';
    const draft = read(page('Evde Salep', `<h2>Evde Salep Yapılışı</h2><p>${told}</p>`));
    expect(draft.ingredients).toEqual(['1 lt. süt', 'salep 4-5 gr', 'şeker 40 gr', 'bir çimdik tuz']);
    expect(draft.steps[0]).toMatch(/^Salep, şeker ve tuz kuru/);
    expect(draft.category).toBe('hot');
  });

  it('is not made out of an article about a food', () => {
    const chard = p(
      'Den Mangold gründlich waschen und die Stiele kürzen.',
      'Die Blätter kurz blanchieren, in Eiswasser legen und gut ausdrücken.',
      'Trocken tupfen, in Beutel geben und einfrieren.',
    );
    expect(importAllFromHtml(page('Mangold: Herkunft und Sorten', `<h2>So geht es</h2>${chard}`))).toEqual([]);
    expect(importAllFromHtml(page('Mangold', `<h2>Mangold einfrieren: so geht es</h2>${chard}`))).toEqual([]);
  });

  it('stands above the list on some pages, with nothing but its name in front', () => {
    const topping =
      'Cream topping: Put the milk and the sugar in a pan. Bring it to the boil and stir until it is thick.';
    const base = 'Biscuit base: Crush the biscuits and mix them with the butter. Press the mixture into a tin.';
    const foods = li('200 g biscuits', '100 g butter', '300 ml milk', '50 g sugar');
    expect(read(page('Cream slice', `${p(base, topping)}<h2>Ingredients</h2>${foods}`))).toMatchObject({
      ingredients: ['200 g biscuits', '100 g butter', '300 ml milk', '50 g sugar'],
      steps: [base, topping],
    });
  });

  it('leaves out what comes back with every picture of a gallery', () => {
    const steps = [
      'Die Zwiebeln schälen und in feine Ringe schneiden.',
      'Das Mehl darüber sieben und alles mischen.',
      BAKE,
    ];
    const pictures = steps
      .map((step, i) => `<div><p>${i + 1} / 3</p><p>${step}</p><p>Teilen per Mail</p></div>`)
      .join('');
    const foods = li('3 Zwiebeln', '200 g Mehl', '100 ml Milch');
    expect(read(page('Zwiebelkuchen', `<h2>Zutaten</h2>${foods}<h2>Zubereitung</h2>${pictures}`)).steps).toEqual(steps);
  });

  it('puts the parts of one meal together, but not two dishes', () => {
    const dish = (name: string, foods: string[], step: string) =>
      `<h2>${name}</h2><h3>Zutaten</h3>${li(...foods)}<h3>Zubereitung</h3>${p(step)}`;
    const meat = dish(
      'Schnitzel',
      ['4 Schnitzel', '2 Eier'],
      'Die Schnitzel in den Eiern wenden und in Butter braten.',
    );
    const salad = dish(
      'Kartoffelsalat',
      ['1 kg Kartoffeln', '3 EL Öl'],
      'Die Kartoffeln kochen, schälen und mit dem Öl mischen.',
    );
    const meal = read(page('Schnitzel mit Kartoffelsalat', meat + salad));
    expect([meal.title, meal.ingredients.length, meal.steps.length]).toEqual(['Schnitzel mit Kartoffelsalat', 4, 2]);
    expect(importAllFromHtml(page('Schnitzel und Kartoffelsalat', meat + salad)).map((draft) => draft.title)).toEqual([
      'Schnitzel',
      'Kartoffelsalat',
    ]);
  });
});

describe('servings, times and the title of a page', () => {
  const foods = li('200 g Mehl', '100 g Nüsse', '3 Eier');
  const recipe = `<h2>Zutaten</h2>${foods}<h2>Zubereitung</h2>${p(KNEAD, BAKE)}`;
  const tarif = `<h2>Malzemeler</h2>${li('2 su bardağı un', '1 su bardağı şeker', '3 yumurta')}<h2>Yapılışı</h2>${p(YOGUR, PISIR)}`;

  it.each([
    ['work beside baking', p('Zubereitungszeit: 30 Minuten', 'Backzeit: 25 Minuten') + recipe, 30, 25],
    ['baking as part of it', p('Zubereitungszeit: 60 Minuten, davon Backzeit: 40 Minuten') + recipe, 20, 40],
    ['names without a colon', p('Hazırlama süresi 20 dk', 'Pişirme süresi 25 dk') + tarif, 20, 25],
    ['a name, and the time in the next line', p('HAZIRLANMA SÜRESİ', '90 dk') + tarif, 90, 0],
    ['at the end of the method', `${recipe}<p>Fertig in 90 Minuten!</p>`, 0, 90],
  ])('reads the times: %s', (_, body, prepMinutes, cookMinutes) => {
    const draft = read(page('Nusskuchen', body));
    expect(draft).toMatchObject({ prepMinutes, cookMinutes });
    expect(draft.steps).toHaveLength(2);
  });

  it.each([
    ['12 dilim', '<p>12 dilim</p>' + tarif, 12],
    ['24 adet kurabiye için', '<p>Yaklaşık 24 adet kurabiye için</p>' + tarif, 24],
    ['24 adet beside a time', p('24 adet', 'Pişirme süresi: 20 dk') + tarif, 24],
    ['below the method', `${recipe}<p>Menge</p><p>Für 4 Personen</p>`, 4],
    ['one egg is no yield', '<p>1 adet</p>' + tarif, null],
  ])('reads how many it makes: %s', (_, body, servings) => {
    expect(read(page('Kurabiye', body))).toMatchObject({ servings });
  });

  it.each([
    ['Rezept: Nusskuchen mit Sahne', 'Nusskuchen mit Sahne'],
    ['Karnıyarık Tarif', 'Karnıyarık'],
    ['Currant Buns (Makes 12)', 'Currant Buns'],
    ['Kısır (4 kişilik)', 'Kısır'],
  ])('takes the dish out of the title %s', (title, dish) => {
    expect(read(page(title, title.includes('ı') ? tarif : recipe)).title).toBe(dish);
  });

  it('prefers the dish over the list to the title of a story', () => {
    const story = `<p>She made everything at home.</p><h2>Vanilla cheesecake</h2><h3>Ingredients</h3>${li('500 g quark', '4 eggs')}
      <h3>Method</h3>${p(MIX, REST)}`;
    expect(read(page('Why my grandmother never bought sweets', story)).title).toBe('Vanilla cheesecake');
  });
});

describe('recipe data with small mistakes', () => {
  const data = (recipe: object) =>
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', ...recipe })}</script>`;

  it('adds a part that the page lists and the data has forgotten, but not the same list in cups', () => {
    const list = ['200 g dates', '100 g flour', '2 eggs'];
    const sauce = ['225 g sugar', '100 g butter', '200 ml cream'];
    const steps = ['Chop the dates and mix them with the flour and the eggs.', 'Simmer the sauce until it is thick.'];
    const pudding = data({
      name: 'Date pudding',
      recipeIngredient: list,
      recipeInstructions: steps,
      recipeYield: '4',
      totalTime: 'PT60M',
    });
    const text = (more: string) => `<h2>Ingredients</h2>${li(...list)}${more}<h2>Method</h2>${ol(...steps)}`;
    expect(
      read(pudding + page('Date pudding', text(`<h3>For the toffee sauce</h3>${li(...sauce)}`))).ingredients,
    ).toEqual([...list, ...sauce]);
    const cups = `<h3>For cup measures:</h3>${li('1 1/4 cups dates', '3/4 cup flour', '2 large eggs')}`;
    expect(read(pudding + page('Date pudding', text(cups))).ingredients).toEqual(list);
  });

  it('survives a page whose text cannot be read', () => {
    const recipe = data({
      name: 'Pancakes',
      recipeIngredient: ['200 g flour', '300 ml milk', '2 eggs'],
      recipeInstructions: ['Whisk everything until smooth.', 'Fry the pancakes in butter.'],
    });
    const broken = vi.spyOn(pageText, 'textRecipes').mockImplementation(() => {
      throw new RangeError('Maximum call stack size exceeded');
    });
    try {
      expect(importAllFromHtml(recipe)[0]?.ingredients).toHaveLength(3);
      expect(broken).toHaveBeenCalled();
      expect(() => importAllFromHtml(page('Pancakes', p(MIX, REST)))).toThrow(RangeError);
    } finally {
      broken.mockRestore();
    }
  });

  it('tells the name of a part from an ingredient and what it is for', () => {
    const kept = (line: string) =>
      importAllFromHtml(
        data({
          name: 'Kek',
          recipeIngredient: ['2 yumurta', line, '1 su bardağı süt'],
          recipeInstructions: 'Pişirin.',
        }),
      )[0]!.ingredients.includes(line);
    for (const line of [
      'Tarçın üzeri için',
      'Zeytin süslemek için',
      'Un tezgah için',
      'Ceviz içi',
      'Tuz, haşlama suyu için',
    ])
      expect(kept(line), line).toBe(true);
    for (const line of ['Hamuru için', 'Kekin üzeri için', 'Hamuru açmak için', 'Pastanın kreması için'])
      expect(kept(line), line).toBe(false);
  });

  it('repairs a comma in brackets and drops the mark of a missing picture', () => {
    const draft = read(
      data({
        name: 'Curry',
        description: '\uFFFCA curry.',
        recipeIngredient: ['2 red peppers (, thinly sliced)', '1 onion'],
        recipeInstructions: ['Chop and cook everything for an hour.'],
      }),
    );
    expect(draft).toMatchObject({ summary: 'A curry.', ingredients: ['2 red peppers, thinly sliced', '1 onion'] });
  });

  it('takes the amounts from the page when the data has nothing but names', () => {
    const list = ['250 g Butter', '200 g Mehl', '3 Eier', 'Salz'];
    const named = data({
      name: 'Rührkuchen',
      recipeIngredient: ['Butter', 'Mehl', 'Eier', 'Salz'],
      recipeInstructions: [KNEAD, BAKE],
    });
    const text = `<h2>Zutaten</h2>${li(...list)}<h2>Zubereitung</h2>${p(KNEAD, BAKE)}`;
    expect(read(named + page('Rührkuchen', text)).ingredients).toEqual(list);
  });

  it('knows the line about the yield from the list, and pints from people', () => {
    const cookies = { name: 'Plätzchen', recipeInstructions: [KNEAD, BAKE] };
    expect(
      read(data({ ...cookies, recipeIngredient: ['Zutaten für 12 Stück', '200 g Mehl', '100 g Butter'] })).ingredients,
    ).toEqual(['200 g Mehl', '100 g Butter']);
    expect(read(data({ ...cookies, recipeIngredient: ['200 g Mehl'], recipeYield: ['2 Pints'] })).servings).toBeNull();
  });
});
