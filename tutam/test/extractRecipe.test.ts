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
