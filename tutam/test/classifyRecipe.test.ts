import { describe, expect, it } from 'vitest';
import { classifyRecipe } from '../src/logic/classifyRecipe';

const EGGS = ['2 eggs', '200 g flour'];
const of = (title: string, site: { category?: unknown; keywords?: unknown } = {}, lines: readonly string[] = EGGS) =>
  classifyRecipe(title, lines, site);

describe('food or drink', () => {
  it('finds drinks from keywords, as a string or a list', () => {
    const milk = ['1 Espresso', '150 ml Milch'];
    expect(of('Flat white', { keywords: 'Kaffee, Frühstück' }, milk)).toMatchObject({ kind: 'drink', category: 'coffee' });
    expect(of('Pfefferminz', { keywords: ['Getränke', 'Eistee'] }, ['1 l Wasser'])).toMatchObject({ kind: 'drink', category: 'tea' });
    expect(of('Green', { category: ['Smoothie'] })).toMatchObject({ kind: 'drink', category: 'cold' });
  });

  it('reads Turkish, with and without its own letters', () => {
    expect(of('Demlik', { category: 'Sıcak İçecekler, Çay' })).toMatchObject({ kind: 'drink', category: 'tea' });
    expect(of('Mercimek Çorbası')).toMatchObject({ kind: 'food', category: 'soup' });
    expect(of('MERCIMEK CORBASI')).toMatchObject({ kind: 'food', category: 'soup' });
  });

  it('does not take a steak or cayenne for tea, nor rice for ice', () => {
    expect(of('Pepper steak', { keywords: 'steak, cayenne, dinner' })).toMatchObject({ kind: 'food', category: 'main' });
    expect(of('Gebratener Reis')).toMatchObject({ kind: 'food', category: 'main' });
    expect(of('Sidecar', {}, ['50 ml Cognac', '20 ml Cointreau', '20 ml Zitronensaft']).category).not.toBe('side');
  });

  it('does not take a cake for a coffee because of a keyword', () => {
    expect(of('Apfelkuchen', { category: 'Kuchen', keywords: 'Kaffee und Kuchen, Obst' })).toMatchObject({
      kind: 'food',
      category: 'baking',
    });
  });

  it('knows a drink by its name or by what is poured into it', () => {
    expect(of('Aperol Spritz', {}, ['80 ml Aperol', '120 ml Prosecco']).kind).toBe('drink');
    expect(of('Sour No. 5', {}, ['60 ml Bourbon', '30 ml Zitronensaft'])).toMatchObject({ kind: 'drink', category: 'cocktail' });
    expect(of('Vişne Şerbeti', {}, ['500 gr vişne', '2 lt su']).kind).toBe('drink');
    // A cake soaked in syrup is not a drink, and rum in a dough does not make one.
    expect(of('Şerbetli Kek', {}, ['3 yumurta', '500 g un']).kind).toBe('food');
    expect(of('Topf', {}, ['500 g Mehl', '2 EL Rum']).kind).toBe('food');
  });
});

describe('a dish that tastes of a drink', () => {
  const DOUGH = ['250 g Mehl', '3 Eier'];
  it.each([
    ['Rotweinkuchen', [...DOUGH, '125 ml Rotwein'], 'baking'],
    ['Latte Macchiato Torte', [...DOUGH, '200 ml Espresso'], 'baking'],
    ['Tea Loaf Cake', ['250 g flour', '200 ml strong tea'], 'baking'],
    ['Matcha Cookies', ['250 g flour', '2 tbsp matcha'], 'baking'],
    ['Bira Mayalı Ekmek', ['500 g un', '1 paket bira mayası'], 'baking'],
    ['Ayran Çorbası', ['2 su bardağı ayran', '1 çay bardağı buğday'], 'soup'],
    ['Kahve Soslu Muhallebi', ['1 litre süt', '2 yemek kaşığı kahve'], 'dessert'],
    ['Old Fashioned Caramel Frosting', ['1 stick butter', '2 cups sugar', '1 cup milk'], undefined],
    ['Penne alla Vodka', ['400 g penne', '100 ml vodka'], 'main'],
    ['Beer Can Chicken', ['1 chicken', '1 can beer'], 'main'],
    ['Schweinebraten mit Biersauce', ['1 kg Schweinebraten', '500 ml Bier'], 'main'],
    ['Lachs mit Sekt-Senf-Soße', ['4 Lachsfilets', '100 ml Sekt'], 'main'],
  ])('%s', (title, lines, category) => {
    const found = of(title, {}, lines);
    expect(found).toMatchObject({ kind: 'food', alcoholic: null, ...(category ? { category } : {}) });
  });

  it('believes the site that calls it food', () => {
    expect(of('Espresso Affogato', { category: 'Dessert' }, ['1 Espresso', '2 Kugeln Vanilleeis']).kind).toBe('food');
  });
});

describe('category', () => {
  it.each([
    ['Kartoffelsalat', undefined, 'salad'],
    ['Käsekuchen', undefined, 'baking'],
    ['Bananenbrot', undefined, 'baking'],
    ['Çilekli yaş pasta', undefined, 'baking'],
    ['Kremalı mantarlı pasta', undefined, 'main'],
    ['Vanilla ice cream', undefined, 'dessert'],
    ['Sütlaç', 'Tatlılar', 'dessert'],
    ['Haydari', 'Meze', 'side'],
    ['Brownies', 'Dessert, Cake', 'baking'],
    ['Roast chicken', undefined, 'main'],
  ])('%s (%s) is %s', (title, category, expected) => {
    expect(of(title, { category }).category).toBe(expected);
  });
});

describe('alcohol', () => {
  const drink = (title: string, ...lines: string[]) => of(title, { category: 'Drinks' }, lines).alcoholic;

  it('is found in the ingredients', () => {
    expect(drink('Glühwein', '1 l Rotwein', '2 Orangen')).toBe(true);
    expect(drink('Sommerbowle', '1 Flasche Sekt', '500 g Erdbeeren')).toBe(true);
    expect(drink('Yaz içkisi', '4 cl rakı', 'su')).toBe(true);
    expect(drink('Sunset', '1 oz triple sec', 'orange juice')).toBe(true);
  });

  it('is not seen where the name only sounds like it, which is no promise that there is none', () => {
    expect(drink('Limonata', '5 limon', '1 su bardağı şeker')).toBeNull();
    expect(drink('Shrub', '2 tbsp white wine vinegar', '100 ml syrup')).toBeNull();
    expect(drink('Ginger cooler', '200 ml ginger beer', '1 lime')).toBeNull();
    expect(drink('Weinfreie Schorle', '0,0 % Wein', 'Wasser')).toBeNull();
  });

  it('counts a cocktail as alcoholic unless it says otherwise', () => {
    expect(drink('House Cocktail', '60 ml base of your choice', 'ice')).toBe(true);
    expect(drink('Virgin Mojito', '10 mint leaves', 'soda')).toBe(false);
    expect(drink('Alkolsüz kokteyl', 'nar suyu', 'soda')).toBe(false);
    // The name is not believed over the list.
    expect(drink('Virgin Mojito', '4 cl white rum', 'soda')).toBe(true);
  });

  it('is not ruled out by the shelf of a site that holds both, nor by its keywords', () => {
    const both = { category: 'Cocktails & Mocktails' };
    expect(of('Jack and Coke', both, ["2 oz Jack Daniel's", '4 oz cola']).alcoholic).not.toBe(false);
    expect(of('Mimosa', both, ['100 ml orange juice', 'bubbly']).alcoholic).not.toBe(false);
    expect(of('Aperol Spritz', both).alcoholic).toBe(true);
    expect(of('Mojito', { keywords: 'mojito, mocktail' }, ['5 cl Havana Club', '1 Limette']).alcoholic).not.toBe(false);
    expect(of('Sangria', { keywords: 'summer, non-alcoholic option' }, ['1 bottle Rioja', '2 oranges']).alcoholic).toBe(true);
    // The name of the drink says it, or a shelf with nothing else on it.
    expect(of('Virgin Mojito', both, ['1 lime', 'mint', 'soda']).alcoholic).toBe(false);
    expect(of('Strawberry Cooler', { category: 'Mocktails' }, ['200 g strawberries', 'soda']).alcoholic).toBe(false);
    expect(of('Erdbeer-Limes', { category: 'Alkoholfreie Getränke' }, ['200 g Erdbeeren']).alcoholic).toBe(false);
  });

  it('is found under more names', () => {
    for (const line of ['2 cl Maraschino', '30 ml crème de cassis', '1 Flasche Weißwein', '1 shot of rum', '4 cl Limoncello', '1 bardak kırmızı şarap']) {
      expect(drink('Getränk', line, '200 ml Soda'), line).toBe(true);
    }
  });

  it('is there when only the other choice has none', () => {
    expect(drink('Punsch', '500 ml Rotwein oder alkoholfreier Rotwein', '2 Orangen')).toBe(true);
    expect(drink('Punsch', '500 ml alkoholfreier Rotwein', '2 Orangen')).not.toBe(true);
  });

  it('is not seen in what is only called like a drink', () => {
    expect(drink('Vanillemilch', '1 TL Vanille (Bourbon)', '250 ml Milch')).toBeNull();
    expect(drink('Limonata', '1 su bardağı su', '2 limon', 'cin biberi')).toBeNull();
  });

  it('is never said about food', () => {
    expect(of('Coq au vin', {}, ['1 chicken', '500 ml red wine']).alcoholic).toBeNull();
  });

  it('files a sandwich with doner under main dishes, and a dip under sides', () => {
    expect(classifyRecipe('Ekmek Arası Tavuk Döner', ['500 g tavuk göğsü', '3 ekmek']).category).toBe('main');
    expect(classifyRecipe('Bayat Ekmek Köftesi', ['1 bayat ekmek', '1 soğan']).category).toBe('main');
    expect(classifyRecipe('Olive Oil Bread Dip', ['¾ cup olive oil', '2 garlic cloves']).category).toBe('side');
    expect(classifyRecipe('Tavuklu Börek', ['3 yufka', '300 g tavuk']).category).toBe('baking');
    expect(classifyRecipe('Chicken Pot Pie', ['2 cups chicken', '1 pie crust']).category).toBe('baking');
  });

  it.each([
    ['Wiener Schnitzel mit Kartoffelsalat', 'main'],
    ['Kabeljau mit Gurkensalat', 'main'],
    ['Buntes Kartoffelgratin mit grünem Salat', 'main'],
    ['Pancakes with vanilla sauce', 'breakfast'],
    ['Hot Cross Buns', 'baking'],
    ['Focaccia', 'baking'],
    ['Çikolatalı Ekler', 'baking'],
    ['Apple Crumble', 'dessert'],
    ['Pavlova', 'dessert'],
    ['Lokum Gibi Kurabiye', 'baking'],
    ['Birchermüsli', 'breakfast'],
    ['Pişi', 'breakfast'],
    ['Kısır', 'salad'],
    ['Cacık', 'side'],
    ['Humus', 'side'],
    ['Salatalık Turşusu', 'side'],
    ['Gazpacho', 'soup'],
    ['Kahveli Truf', 'dessert'],
    ['Kaffeeeis', 'dessert'],
    ['Affogato', 'dessert'],
    ['Tepside Köfte', 'main'],
  ])('files %s under %s', (title, category) => {
    expect(of(title)).toMatchObject({ kind: 'food', category });
  });

  it('believes the label of the site before the word beside the dish', () => {
    expect(of('Räucherlachs auf Brot', { category: 'Hauptspeise' }).category).toBe('main');
  });

  it('knows hot drinks by their Turkish names', () => {
    for (const title of ['Sahlep', 'Salep', 'Ihlamur']) expect(of(title), title).toMatchObject({ kind: 'drink', category: 'hot' });
  });

  it('knows fruit that steeps in a spirit from food cooked with it', () => {
    expect(of('Sloe Gin', {}, ['500 g sloes', '700 ml gin'])).toMatchObject({ kind: 'drink', alcoholic: true });
    expect(of('Cranberry Vodka', {}, ['300 g cranberries', '700 ml vodka'])).toMatchObject({ kind: 'drink', alcoholic: true });
    expect(of('Penne alla Vodka', {}, ['400 g penne', '50 ml vodka']).kind).toBe('food');
    expect(of('Elderflower Cordial', {}, ['20 elderflower heads', '1 kg sugar']).kind).toBe('drink');
    expect(of('Vişne Suyu', {}, ['1 kg vişne', '2 su bardağı şeker']).kind).toBe('drink');
  });
});
