import { describe, expect, it } from 'vitest';
import { classifyRecipe } from '../src/logic/classifyRecipe';

const EGGS = ['2 eggs', '200 g flour'];
const of = (title: string, site: { category?: unknown; keywords?: unknown } = {}, lines: readonly string[] = EGGS) =>
  classifyRecipe(title, lines, site);

describe('food or drink', () => {
  it('finds drinks from keywords, as a string or a list', () => {
    expect(of('Flat white', { keywords: 'Kaffee, Frühstück' })).toMatchObject({ kind: 'drink', category: 'coffee' });
    expect(of('Pfefferminz', { keywords: ['Getränke', 'Eistee'] })).toMatchObject({ kind: 'drink', category: 'tea' });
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

  it('is never said about food', () => {
    expect(of('Coq au vin', {}, ['1 chicken', '500 ml red wine']).alcoholic).toBeNull();
  });
});
