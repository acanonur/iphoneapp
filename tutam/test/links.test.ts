import { describe, expect, it } from 'vitest';
import {
  isSameLink,
  linkIn,
  linksIn,
  platformOf,
  recipeLinks,
  siteOf,
  tidyLink,
  withoutLinks,
} from '../src/import/links';

describe('linkIn', () => {
  it('finds the link in what a share menu or a clipboard hands over', () => {
    expect(linkIn('https://example.com/soup')).toBe('https://example.com/soup');
    expect(linkIn('Bunu dene! 🍲\nhttps://vm.tiktok.com/ZNabc123/ çok kolay')).toBe('https://vm.tiktok.com/ZNabc123/');
    expect(linkIn('(https://youtu.be/abcdefghijk).')).toBe('https://youtu.be/abcdefghijk');
    expect(linkIn('Tarif:https://youtu.be/abcdefghijk?si=x')).toBe('https://youtu.be/abcdefghijk?si=x');
  });

  it('adds what an address bar leaves out', () => {
    expect(linkIn('www.example.com/soup')).toBe('https://www.example.com/soup');
    expect(linkIn('example.com/soup')).toBe('https://example.com/soup');
    expect(linkIn('youtu.be/abcdefghijk')).toBe('https://youtu.be/abcdefghijk');
    expect(linkIn('sieh mal instagram.com/reel/Cabc_1-2/')).toBe('https://instagram.com/reel/Cabc_1-2/');
  });

  it('takes no ordinary words or numbers for a link', () => {
    for (const text of ['', 'soup', '2.5 cups flour', '1.5', 'Mix well.Then bake.', 'e.g. basil', 'me@example.com']) {
      expect(linkIn(text), text).toBeNull();
    }
  });
});

describe('platformOf', () => {
  it('knows the services by their hosts, and nothing else', () => {
    expect(platformOf('https://m.youtube.com/watch?v=abcdefghijk')).toBe('youtube');
    expect(platformOf('https://vt.tiktok.com/ZSabc/')).toBe('tiktok');
    expect(platformOf('https://twitter.com/a/status/1')).toBe('x');
    expect(platformOf('https://www.instagram.com/p/Cabc/')).toBe('instagram');
    expect(platformOf('https://www.facebook.com/reel/1')).toBe('closed');
    expect(platformOf('https://notyoutube.com/watch?v=abcdefghijk')).toBe('web');
    expect(platformOf('https://youtube.com.example.org/watch?v=abcdefghijk')).toBe('web');
    expect(platformOf('https://relax.com/')).toBe('web');
    expect(platformOf('nonsense')).toBe('web');
  });
});

describe('tidyLink', () => {
  it('drops what only says who shared it, and keeps the rest', () => {
    expect(tidyLink('http://example.com/soup?utm_source=ig&id=7&fbclid=x#comments')).toBe(
      'https://example.com/soup?id=7',
    );
    expect(tidyLink('https://example.com/?p=12&lang=tr')).toBe('https://example.com/?p=12&lang=tr');
    expect(tidyLink('https://example.com/mercimek-%C3%A7orbas%C4%B1/')).toBe(
      'https://example.com/mercimek-%C3%A7orbas%C4%B1/',
    );
  });

  it('leaves what is no link as it is', () => {
    expect(tidyLink('Grandma')).toBe('Grandma');
  });
});

describe('linksIn', () => {
  it('knows what each link was called, on its line or on the one above', () => {
    const text =
      'Full recipe: https://example.com/a and shop: https://example.com/b\n\nZum Rezept\n👉 https://example.com/c';
    expect(linksIn(text)).toEqual([
      { url: 'https://example.com/a', label: 'Full recipe:' },
      { url: 'https://example.com/b', label: 'and shop:' },
      { url: 'https://example.com/c', label: 'Zum Rezept' },
    ]);
  });

  it('leaves the bracket that belongs to an address', () => {
    const mule = 'https://example.com/wiki/Mule_(cocktail)';
    for (const [text, url] of [
      [`See ${mule}.`, mule],
      [`A mule (${mule}).`, mule],
      ['A soup (https://example.com/soup).', 'https://example.com/soup'],
      ['“https://example.com/soup”', 'https://example.com/soup'],
    ] as const) {
      expect(linksIn(text)[0]?.url, text).toBe(url);
    }
  });

  it('can take them all out', () => {
    expect(withoutLinks('Try this https://example.com/a')).toBe('Try this');
    expect(withoutLinks('https://example.com/a')).toBe('');
  });
});

describe('recipeLinks', () => {
  it('prefers the link that says it is the recipe', () => {
    const text = [
      'My cookbook: https://example.com/shop/book',
      'Printable recipe: https://example.com/walnut-soup',
      'More recipes: https://example.com/recipes',
      'Instagram: https://instagram.com/example',
      'My pan: https://amzn.to/abc',
      'https://example.com/',
    ].join('\n');
    expect(recipeLinks(text, 'Walnut soup in ten minutes')).toEqual(['https://example.com/walnut-soup']);
  });

  it('recognises the dish in an address, also across German and Turkish spelling', () => {
    expect(recipeLinks('https://example.com/kaesespaetzle-omas-art', 'Käsespätzle wie bei Oma')).toHaveLength(1);
    expect(recipeLinks('Hier: https://example.com/2024/firinda-sebzeli-kofte', 'Fırında Sebzeli Köfte')).toHaveLength(
      1,
    );
    expect(recipeLinks('https://example.com/about-us', 'Käsespätzle wie bei Oma')).toEqual([]);
  });

  it('does not take one of the cook’s other recipes for this one', () => {
    const others = 'https://example.com/lentil-soup-recipe\nhttps://example.com/apple-pie-recipe';
    expect(recipeLinks(others, 'My favourite way to cook aubergines')).toEqual([]);
    expect(recipeLinks(`${others}\nhttps://example.com/aubergine-recipe`, 'My favourite aubergine')).toEqual([
      'https://example.com/aubergine-recipe',
    ]);
    // A single one is most likely meant.
    expect(recipeLinks('https://example.com/imam-bayildi-recipe', 'My favourite way to cook aubergines')).toHaveLength(
      1,
    );
  });

  it('names each page once, the likeliest first', () => {
    const text =
      'https://example.com/plum-cake?utm_source=yt\nRecipe: https://example.com/plum-cake\nIngredients: https://example.com/plum-cake-recipe';
    expect(recipeLinks(text, 'Plum cake')).toEqual([
      'https://example.com/plum-cake-recipe',
      'https://example.com/plum-cake',
    ]);
  });
});

describe('isSameLink', () => {
  it('overlooks what makes no difference', () => {
    const page = 'https://www.example.com/soup/';
    for (const same of ['http://example.com/soup', 'https://m.example.com/soup/?utm_source=x#comments', page]) {
      expect(isSameLink(page, same), same).toBe(true);
    }
    for (const other of ['https://example.com/soup-2', 'https://example.com/soup?id=2', 'Grandma', '']) {
      expect(isSameLink(page, other), other).toBe(false);
    }
    expect(isSameLink('Grandma', 'Grandma')).toBe(false);
  });
});

describe('siteOf', () => {
  it('names the website of a link, and nothing else', () => {
    expect(siteOf('https://www.example.com/soup')).toBe('example.com');
    expect(siteOf('https://m.youtube.com/watch?v=abcdefghijk')).toBe('youtube.com');
    for (const source of ['Grandma', 'example.com', '', undefined]) expect(siteOf(source)).toBeNull();
  });
});
