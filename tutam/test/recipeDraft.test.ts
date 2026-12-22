import { describe, expect, it } from 'vitest';
import { calmName, dishName, draftFromText, postName } from '../src/logic/recipeDraft';

describe('dishName', () => {
  it.each([
    ['Kısır Tarifi - Adım Adım Videolu Anlatım!', 'Kısır'],
    ['Mercimek Çorbası Tarifi', 'Mercimek Çorbası'],
    ['Cheesecake tarifi,', 'Cheesecake'],
    ['Sütlaç nasıl yapılır? İşte malzemeleri ve püf noktaları', 'Sütlaç'],
    ['VİŞNE ŞERBETİ NASIL YAPILIR?', 'VİŞNE ŞERBETİ'],
    ['Soğuk kahve nasıl yapılır? Buzlu kahve nasıl hazırlanır?', 'Soğuk kahve'],
    ['Aperol Spritz - das beste Rezept Rezept', 'Aperol Spritz'],
    ['Whiskey Sour Cocktail | Rezept - so geht der Klassiker', 'Whiskey Sour Cocktail'],
    ['Easy Lasagna Recipe', 'Easy Lasagna'],
    ['Evde Salep Tarifi: Pratik ve Lezzetli', 'Evde Salep'],
    ['Kırmızı Mercimek Çorbası Tarifi (videolu)', 'Kırmızı Mercimek Çorbası'],
    ['Lasagne Rezept - wie beim Italiener', 'Lasagne'],
    ['Kartoffelsuppe Grundrezept - mit Würstchen - einfach', 'Kartoffelsuppe'],
    ['Omas Rezept: Vanillekipferl', 'Omas Rezept: Vanillekipferl'],
    ['Günün Tarifi: Mercimek Çorbası', 'Günün Tarifi: Mercimek Çorbası'],
    ['Ayşe Teyze’nin Tarifi: Yaprak Sarma', 'Ayşe Teyze’nin Tarifi: Yaprak Sarma'],
    ['Pratik Kahvaltı Tarifi - Peynirli Omlet', 'Pratik Kahvaltı Tarifi - Peynirli Omlet'],
    ['My Aunt Mary’s Recipe: Scones', 'My Aunt Mary’s Recipe: Scones'],
    ['Quick Weeknight Recipe: Lemon Pasta', 'Quick Weeknight Recipe: Lemon Pasta'],
    ['Schnelles vegetarisches Rezept: Linsencurry', 'Schnelles vegetarisches Rezept: Linsencurry'],
    ['Easy Apple Pie Recipe - Ready in an Hour', 'Easy Apple Pie'],
    ['Lemon Cake - The Best', 'Lemon Cake - The Best'],
    ['How to Make a Proper Mojito', 'Proper Mojito'],
    ['How to make perfect rice', 'Perfect rice'],
    ['Gin & Tonic', 'Gin & Tonic'],
    ['Rezept', 'Rezept'],
    ['Rezept: Haferflockenbrot', 'Haferflockenbrot'],
    ['[Recipe] Lemon Iced Tea', 'Lemon Iced Tea'],
    ['Karnıyarık Tarif', 'Karnıyarık'],
    ['Lahmacun Tarifi ve Videosu', 'Lahmacun'],
    ['Currant Buns (Makes 12)', 'Currant Buns'],
    ['Reçelli Kurabiye Tarifi (24 adet)', 'Reçelli Kurabiye'],
    ['Tiramisu (ohne Ei)', 'Tiramisu (ohne Ei)'],
    ['Peynirli 15 Kolay Tarif', 'Peynirli 15 Kolay Tarif'],
    ['Kusursuz Tarif', 'Kusursuz Tarif'],
  ])('%s', (title, name) => expect(dishName(title)).toBe(name));
});

describe('calmName', () => {
  it('stops shouting, in the letters of the language', () => {
    expect(calmName('IŞKIN KÖKÜ VE ISPANAK', true)).toBe('Işkın Kökü ve Ispanak');
    expect(calmName('MERCİMEK ÇORBASI', true)).toBe('Mercimek Çorbası');
    expect(calmName('BEST BBQ RIBS WITH HONEY', false)).toBe('Best BBQ Ribs with Honey');
  });

  it('leaves every other name alone', () => {
    expect(calmName('Omas Käsekuchen', false)).toBe('Omas Käsekuchen');
    expect(calmName('BLT', false)).toBe('BLT');
  });
});

describe('postName', () => {
  it('drops hashtags and pictures', () => {
    expect(postName('Sticky toffee pudding 😍🔥 #pudding #dessert')).toBe('Sticky toffee pudding');
    expect(postName('🍋 LİMONLU KEK 🍋 | #kek')).toBe('Limonlu Kek');
    expect(postName('#yummy 😋')).toBe('');
  });
});

describe('draftFromText', () => {
  it('fills the form from a caption, and leaves open what the caption does not say', () => {
    const draft = draftFromText(`Fırında karnabahar tarifi 😍

Malzemeler:
1 adet karnabahar
3 yemek kaşığı zeytinyağı
1 tatlı kaşığı kırmızı biber

Yapılışı:
Karnabaharı çiçeklerine ayırın.
Yağ ve baharatla karıştırın.
200 derecede 25 dakika pişirin.`);
    expect(draft).toEqual({
      title: 'Fırında karnabahar',
      summary: '',
      kind: 'food',
      category: 'main',
      alcoholic: null,
      servings: null,
      prepMinutes: 0,
      cookMinutes: 0,
      ingredients: ['1 adet karnabahar', '3 yemek kaşığı zeytinyağı', '1 tatlı kaşığı kırmızı biber'],
      steps: ['Karnabaharı çiçeklerine ayırın.', 'Yağ ve baharatla karıştırın.', '200 derecede 25 dakika pişirin.'],
      notes: '',
    });
  });

  it('takes the name from the title of the post when the text has none', () => {
    const text =
      'Zutaten:\n200 g Mehl\n2 Eier\n300 ml Milch\n\nZubereitung:\nAlles verrühren.\nIn der Pfanne ausbacken.';
    expect(draftFromText(text, 'Pfannkuchen wie bei Oma | Rezept 🥞')?.title).toMatch(/^Pfannkuchen/);
  });

  it('finds nothing in a text about food', () => {
    expect(draftFromText('What a dinner! Thank you all for coming, see you next Friday at 7. 🍷')).toBeNull();
  });
});
