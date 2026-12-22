import { describe, expect, it } from 'vitest';
import { extractRecipe } from '../src/logic/extractRecipe';

/** Captions in the style of real posts. All of them are made up for these tests. */
describe('extractRecipe', () => {
  it('reads a Turkish caption with pictures for bullets and a second list for the filling', () => {
    const recipe = extractRecipe(`Pazar kahvaltısının yıldızı: ıspanaklı gözleme 😍💚 Kaydetmeyi unutmayın!

Malzemeler
🌱 3 su bardağı un
🌱 1 su bardağı ılık su
🌱 1 çay kaşığı tuz
İç harcı için:
🌱 500 gr ıspanak
🌱 1 adet kuru soğan
🌱 150 gr beyaz peynir

Yapılışı
1️⃣ Un, su ve tuzu yoğurup 20 dakika dinlendirin.
2️⃣ Ispanağı ve soğanı ince ince doğrayın, peynirle karıştırın.
3️⃣ Hamuru açıp harcı yayın, kapatın.
4️⃣ Sıcak tavada iki yüzünü de kızartın.

Afiyet olsun 🌸
#gözleme #kahvaltı #tarif`);
    expect(recipe).toMatchObject({
      title: 'ıspanaklı gözleme',
      servings: null,
      ingredients: [
        '3 su bardağı un',
        '1 su bardağı ılık su',
        '1 çay kaşığı tuz',
        '500 gr ıspanak',
        '1 adet kuru soğan',
        '150 gr beyaz peynir',
      ],
    });
    expect(recipe?.steps).toEqual([
      'Un, su ve tuzu yoğurup 20 dakika dinlendirin.',
      'Ispanağı ve soğanı ince ince doğrayın, peynirle karıştırın.',
      'Hamuru açıp harcı yayın, kapatın.',
      'Sıcak tavada iki yüzünü de kızartın.',
    ]);
  });

  it('reads a German caption without a single line break', () => {
    expect(
      extractRecipe(
        'Schneller Gurkensalat für heiße Tage ☀️ Zutaten für 2 Personen: 1 Salatgurke, 150 g Joghurt, 1 EL Zitronensaft, 1 TL Zucker, Salz und Pfeffer. Zubereitung: Die Gurke in dünne Scheiben hobeln und salzen. Joghurt, Zitronensaft und Zucker verrühren. Die Gurke ausdrücken, mit dem Dressing mischen und 10 Minuten ziehen lassen. Speichern und nachmachen! #gurkensalat #sommerküche',
      ),
    ).toEqual({
      title: 'Schneller Gurkensalat für heiße Tage',
      servings: 2,
      minutes: null,
      prepMinutes: 0,
      ingredients: ['1 Salatgurke', '150 g Joghurt', '1 EL Zitronensaft', '1 TL Zucker', 'Salz und Pfeffer'],
      steps: [
        'Die Gurke in dünne Scheiben hobeln und salzen. Joghurt, Zitronensaft und Zucker verrühren. Die Gurke ausdrücken, mit dem Dressing mischen und 10 Minuten ziehen lassen.',
      ],
    });
  });

  it('needs no headings', () => {
    expect(
      extractRecipe(`One pan lemon chicken 🍋

4 chicken thighs
2 tbsp olive oil
1 lemon, sliced
4 cloves garlic
1 tsp oregano

1. Preheat the oven to 400F.
2. Rub the chicken with oil, garlic and oregano.
3. Lay the lemon on top and roast for 35 minutes.

Follow for more easy dinners!`),
    ).toMatchObject({
      title: 'One pan lemon chicken',
      ingredients: ['4 chicken thighs', '2 tbsp olive oil', '1 lemon, sliced', '4 cloves garlic', '1 tsp oregano'],
      steps: [
        'Preheat the oven to 400F.',
        'Rub the chicken with oil, garlic and oregano.',
        'Lay the lemon on top and roast for 35 minutes.',
      ],
    });
  });

  it('reads the servings at the end, and the lists of two components', () => {
    const recipe = extractRecipe(`STICKY DATE PUDDING

For the pudding:
- 200g dates
- 1 tsp baking soda
- 60g butter
- 2 eggs
- 180g self-raising flour

For the sauce:
- 200ml cream
- 150g brown sugar
- 50g butter

Method:
Soak the dates in boiling water with the baking soda for 10 minutes.
Beat the butter with the eggs, then fold in the flour and the dates.
Bake at 180C for 30 minutes.
Simmer the cream, sugar and butter until thick and pour it over the pudding.

Serves 6`);
    expect(recipe).toMatchObject({ title: 'STICKY DATE PUDDING', servings: 6 });
    expect(recipe?.ingredients).toHaveLength(8);
    expect(recipe?.steps).toHaveLength(4);
  });

  it('understands amounts behind the name', () => {
    expect(
      extractRecipe(`Mayasız pişi

Un 3 su bardağı
Yoğurt 1 su bardağı
Kabartma tozu 1 paket
Tuz 1 tatlı kaşığı

Bütün malzemeleri yoğurun. Parçalara ayırıp açın. Kızgın yağda kızartın.`),
    ).toMatchObject({
      title: 'Mayasız pişi',
      ingredients: ['Un 3 su bardağı', 'Yoğurt 1 su bardağı', 'Kabartma tozu 1 paket', 'Tuz 1 tatlı kaşığı'],
      steps: ['Bütün malzemeleri yoğurun. Parçalara ayırıp açın. Kızgın yağda kızartın.'],
    });
  });

  it('leaves the advertisement out', () => {
    expect(
      extractRecipe(`Rhabarberschorle selbst gemacht

Du brauchst:
– 500 g Rhabarber
– 100 g Zucker
– 750 ml Wasser
– Sprudel zum Auffüllen

So geht's:
Rhabarber klein schneiden und mit Zucker und Wasser 15 Minuten köcheln.
Durch ein Sieb gießen und abkühlen lassen.
Mit Sprudel auffüllen und mit Eis servieren.

*Werbung | unbezahlt*
Link zum Topf in der Bio`)?.steps,
    ).toEqual([
      'Rhabarber klein schneiden und mit Zucker und Wasser 15 Minuten köcheln.',
      'Durch ein Sieb gießen und abkühlen lassen.',
      'Mit Sprudel auffüllen und mit Eis servieren.',
    ]);
  });

  it('goes on behind a remark in brackets, and keeps it with the line above', () => {
    expect(
      extractRecipe(`Semolina cake

Ingredients
1 cup butter
(2 sticks, soft)
2 cups semolina
(fine, not coarse)
1 cup milk
Vanilla

Method
Beat the butter until it is pale.
Stir in the semolina and the milk.
(The batter will be quite thin.)
Pour it into a tin.
Bake for 35 minutes.`),
    ).toMatchObject({
      ingredients: ['1 cup butter (2 sticks, soft)', '2 cups semolina (fine, not coarse)', '1 cup milk', 'Vanilla'],
      steps: [
        'Beat the butter until it is pale.',
        'Stir in the semolina and the milk. (The batter will be quite thin.)',
        'Pour it into a tin.',
        'Bake for 35 minutes.',
      ],
    });
  });

  it('keeps long lines without an amount in the list', () => {
    expect(
      extractRecipe(`Mercimekli börek

Malzemeler
2 yumurta
1 su bardağı yeşil mercimek
Aldığı kadar un (yaklaşık 4 su bardağı kadar un gerekir)
Tuz ve isteğe göre taze çekilmiş karabiber

Yapılışı
Mercimeği haşlayıp süzün.
Hamuru yoğurup açın.
Mercimeği yayıp sarın ve 40 dakika pişirin.`)?.ingredients,
    ).toEqual([
      '2 yumurta',
      '1 su bardağı yeşil mercimek',
      'Aldığı kadar un (yaklaşık 4 su bardağı kadar un gerekir)',
      'Tuz ve isteğe göre taze çekilmiş karabiber',
    ]);
  });

  it('keeps a step that says a thing twice, or sounds like an advertisement', () => {
    const steps = [
      'Zwiebeln schälen und würfeln, Möhren schälen und würfeln, Lauch waschen und würfeln.',
      'Alles 5 Minuten andünsten.',
      'Turn on the broiler for the last 2 minutes.',
      'Hamuru 4 eşit parçaya paylaştırın.',
      'Kalıbı önceden ısıtılmış fırına gönderin.',
      'Pişerken fırınınızı takip edin.',
      'Die Oberfläche mit einem Messer markieren.',
      'Danach folgt die Sauce mit 100 ml Sahne.',
      'Cover with a cloth (see below).',
      'Mit Salz und Pfeffer würzen und servieren.',
    ];
    const recipe = extractRecipe(
      `Gemüsepfanne\n\nZutaten\n2 Zwiebeln\n3 Möhren\n1 Stange Lauch\n2 EL Öl\n\nZubereitung\n${steps.join('\n')}`,
    );
    expect(recipe?.steps).toEqual(steps);
  });

  it.each([
    ['Prep: 20 mins\nCook: 1 hr 30 mins', 110, 20],
    ['Cook Time: 1 hour hour 15 minutes minutes', 75, 0],
    ['Vorbereitungszeit: 20 Min.\nKochzeit: 1 Std. 30 Min.', 110, 20],
    ['Hazırlık: 15 dk\nPişirme: 1 saat 20 dakika', 95, 15],
    ['Total time: 1 hour 45', 105, 0],
  ])('reads the times of a copied card: %s', (times, minutes, prepMinutes) => {
    const text = `Stew\n${times}\n\nIngredients\n500 g beef\n2 onions\n1 l stock\n\nMethod\nBrown the beef.\nAdd the rest and simmer.`;
    expect(extractRecipe(text)).toMatchObject({ minutes, prepMinutes });
  });

  it('gives the list when the method is only in the video', () => {
    const recipe = extractRecipe(`Cevizli havuçlu kek 🥕

3 yumurta
1,5 su bardağı şeker
1 su bardağı sıvı yağ
2 su bardağı rendelenmiş havuç
2,5 su bardağı un
1 paket kabartma tozu

Yapılışı videoda ⬆️`);
    expect(recipe?.ingredients).toHaveLength(6);
    expect(recipe?.steps).toEqual([]);
  });

  it.each([
    [
      'a workout',
      'Leg day 🔥\n4 sets of 12 squats\n3 sets of 10 lunges\n2 minutes plank\nRest 60 seconds between sets',
    ],
    ['a shop', 'Yeni ürünler geldi! 500 g bal 250 TL, 1 kg ceviz 400 TL. Sipariş için DM. Kargo bedava 📦'],
    ['a diary', 'Heute waren wir im Garten und haben 3 kg Äpfel geerntet. Morgen gibt es Kuchen! Wer kommt vorbei?'],
    ['a teaser', 'This is the best pasta I have ever made. Comment PASTA and I will send you the recipe!'],
    ['nothing', '   \n\n 🍕🍕🍕 #pizza '],
  ])('finds no recipe in %s', (_, text) => expect(extractRecipe(text)).toBeNull());
});
