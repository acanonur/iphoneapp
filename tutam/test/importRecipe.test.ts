import { describe, expect, it } from 'vitest';
import {
  cleanText,
  extractJsonLd,
  findRecipeNodes,
  importAllFromHtml,
  importFromHtml,
  parseDuration,
  parseInstructions,
  parseYield,
} from '../src/logic/importRecipe';

/** A page as recipe sites publish it: the recipe inside an @graph, next to other things. */
const SOUP_PAGE = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <title>Linsensuppe &amp; Brot – Mein Blog</title>
  <script src="/analytics.js"></script>
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":["Recipe"],"name":"Linsensuppe &amp; Brot","description":"<p>Eine einfache Suppe.</p>","recipeYield":"4 Portionen","prepTime":"PT10M","cookTime":"PT30M","recipeCategory":"Suppe","recipeIngredient":["200 g rote Linsen","1 Zwiebel, gewürfelt","1 EL Tomatenmark"],"recipeInstructions":[{"@type":"HowToStep","text":"Zwiebel anbraten."},{"@type":"HowToSection","name":"Kochen","itemListElement":[{"@type":"HowToStep","text":"Linsen zugeben."},{"@type":"HowToStep","text":"30 Minuten köcheln."}]}]}]}</script>
</head>
<body><h1>Linsensuppe &amp; Brot</h1></body>
</html>`;

const ldScript = (json: string, attributes = 'type="application/ld+json"') => `<script ${attributes}>${json}</script>`;

/** A page with recipe data; two ingredients unless the test gives its own, because a page without any is no recipe. */
const page = (fields: object) =>
  ldScript(JSON.stringify({ '@type': 'Recipe', name: 'Dish', recipeIngredient: ['2 eggs', '200 g flour'], ...fields }));

describe('importFromHtml', () => {
  it('reads a whole recipe page into a draft', () => {
    expect(importFromHtml(SOUP_PAGE)).toEqual({
      kind: 'food',
      category: 'soup',
      title: 'Linsensuppe & Brot',
      summary: 'Eine einfache Suppe.',
      servings: 4,
      prepMinutes: 10,
      cookMinutes: 30,
      alcoholic: null,
      ingredients: ['200 g rote Linsen', '1 Zwiebel, gewürfelt', '1 EL Tomatenmark'],
      steps: ['Zwiebel anbraten.', 'Linsen zugeben.', '30 Minuten köcheln.'],
      notes: '',
    });
  });

  it('reads a cocktail as a drink and takes its only time from totalTime', () => {
    const draft = importFromHtml(
      page({
        name: 'Negroni',
        recipeCategory: 'Cocktail',
        totalTime: 'PT5M',
        recipeYield: 1,
        recipeIngredient: ['3 cl gin', '3 cl Campari', '3 cl sweet vermouth'],
        recipeInstructions: 'Stir with ice and strain.',
      }),
    );
    expect(draft).toMatchObject({
      kind: 'drink',
      category: 'cocktail',
      alcoholic: true,
      prepMinutes: 0,
      cookMinutes: 5,
      servings: 1,
      steps: ['Stir with ice and strain.'],
    });
  });

  it('gives cooking the rest of the total when only prep and total are given', () => {
    expect(importFromHtml(page({ name: 'Stew', prepTime: 'PT20M', totalTime: 'PT2H' }))).toMatchObject({
      prepMinutes: 20,
      cookMinutes: 100,
    });
  });

  it('cuts a long description at a word boundary with an ellipsis', () => {
    const summaryOf = (description: string) =>
      String(importFromHtml(page({ description }))?.summary);

    // 80 × "word " + "end" is 403 characters. The first 299 are 60 whole words with a
    // space right after them, so all 60 stay and the ellipsis makes it 300.
    expect(summaryOf(`${'word '.repeat(80)}end`)).toBe(`${'word '.repeat(60).trim()}…`);

    // One character more in front and character 299 falls inside the 60th word,
    // which is dropped rather than cut in half.
    const shifted = summaryOf(`x${'word '.repeat(80)}`);
    expect(shifted).toBe(`x${'word '.repeat(59).trim()}…`);
    expect(shifted.length).toBe(1 + 59 * 4 + 58 + 1); // x, 59 words, 58 spaces, …
  });

  it('keeps a description of exactly 300 characters whole', () => {
    const description = 'a'.repeat(300);
    expect(importFromHtml(page({ description }))?.summary).toBe(description);
  });

  it('leaves empty what the recipe does not say, and does not invent the servings', () => {
    expect(importFromHtml(page({ name: 'Toast' }))).toEqual({
      kind: 'food',
      category: 'main',
      alcoholic: null,
      title: 'Toast',
      summary: '',
      servings: null,
      prepMinutes: 0,
      cookMinutes: 0,
      ingredients: ['2 eggs', '200 g flour'],
      steps: [],
      notes: '',
    });
  });

  it('cleans ingredient lines and otherwise keeps them as they are written', () => {
    const recipeIngredient = ['<b>2</b> cups&nbsp;flour', '1 &frac12; tsp salt', ''];
    expect(importFromHtml(page({ recipeIngredient }))?.ingredients).toEqual(['2 cups flour', '1 ½ tsp salt']);
  });

  it('is null for a category page: recipe data, but nothing to cook', () => {
    expect(importFromHtml(page({ name: 'Suppen-Rezepte', recipeIngredient: [] }))).toBeNull();
    expect(importFromHtml(page({ recipeIngredient: ['1 egg'] }))).toBeNull();
    expect(importFromHtml(page({ recipeIngredient: ['1 egg'], recipeInstructions: 'Boil it.' }))).not.toBeNull();
  });

  it('is null for a page without recipe data', () => {
    expect(importFromHtml('<html><body>Hello</body></html>')).toBeNull();
    expect(importFromHtml(ldScript('{"@type":"Article","name":"News"}'))).toBeNull();
  });
});

describe('extractJsonLd', () => {
  it('skips a block that is not valid JSON and reads the next one', () => {
    const html = ldScript('{"@type": "Recipe", "name": ') + ldScript('{"@type":"Recipe","name":"Second"}');
    expect(extractJsonLd(html)).toEqual([{ '@type': 'Recipe', name: 'Second' }]);
  });

  it('opens up a top-level array', () => {
    const html = ldScript('[{"@type":"BreadcrumbList"},{"@type":"Recipe","name":"Pide"}]');
    expect(extractJsonLd(html)).toEqual([{ '@type': 'BreadcrumbList' }, { '@type': 'Recipe', name: 'Pide' }]);
  });

  it('opens up an @graph and drops its bare wrapper', () => {
    const html = ldScript('{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Recipe","name":"Börek"}]}');
    expect(extractJsonLd(html)).toEqual([{ '@type': 'WebPage' }, { '@type': 'Recipe', name: 'Börek' }]);
  });

  it('finds the script tag whatever the quoting, case and attribute order', () => {
    const json = '{"@type":"Recipe","name":"X"}';
    const variants = [
      `type='application/ld+json'`,
      `TYPE="APPLICATION/LD+JSON"`,
      `type=application/ld+json`,
      `id="schema" class="yoast-schema-graph" type="application/ld+json"`,
      `type = "application/ld+json" nonce="abc"`,
      `type=" application/ld+json "`,
    ];
    for (const attributes of variants) {
      expect(extractJsonLd(`<SCRIPT ${attributes}>\n${json}\n</SCRIPT >`)).toEqual([{ '@type': 'Recipe', name: 'X' }]);
    }
  });

  it('ignores scripts of other types, including a data-type attribute that looks right', () => {
    const json = '{"@type":"Recipe","name":"X"}';
    const html = `<script>var a = ${json};</script><script type="text/javascript">${json}</script><script data-type="application/ld+json">${json}</script>`;
    expect(extractJsonLd(html)).toEqual([]);
  });

  it('reads JSON with raw line breaks inside strings, as some plugins write it', () => {
    const html = ldScript('{"@type":"Recipe","name":"Two\nlines"}');
    expect(extractJsonLd(html)).toEqual([{ '@type': 'Recipe', name: 'Two lines' }]);
  });

  it('reads a block wrapped in CDATA', () => {
    const html = ldScript('//<![CDATA[\n{"@type":"Recipe","name":"Old"}\n//]]>');
    expect(extractJsonLd(html)).toEqual([{ '@type': 'Recipe', name: 'Old' }]);
  });

  it('drops values that are not objects and empty blocks', () => {
    expect(extractJsonLd(ldScript('42') + ldScript('') + ldScript('["a", null]'))).toEqual([]);
  });
});

describe('findRecipeNodes', () => {
  it('finds a type given as a string or inside a list', () => {
    const recipe = { '@type': ['Recipe', 'NewsArticle'], name: 'R' };
    const plain = { '@type': 'Recipe' };
    expect(findRecipeNodes([{ '@type': 'WebSite' }, recipe, null, 'x', plain])).toEqual([recipe, plain]);
  });

  it('accepts a fully written schema.org type', () => {
    const recipe = { '@type': 'http://schema.org/Recipe' };
    expect(findRecipeNodes([recipe])).toEqual([recipe]);
  });

  it('looks inside a page whose main entity is the recipe', () => {
    const recipe = { '@type': 'Recipe', name: 'Inner' };
    expect(findRecipeNodes([{ '@type': 'WebPage', mainEntity: recipe }])).toEqual([recipe]);
  });

  it('is empty when nothing is a recipe', () => {
    expect(findRecipeNodes([{ '@type': 'WebSite' }, { '@type': 'RecipeCollection' }, {}])).toEqual([]);
    expect(findRecipeNodes([])).toEqual([]);
  });
});

describe('importAllFromHtml', () => {
  const recipe = (name: string, main: string, steps = [`Cook the ${main}.`]) => ({
    '@type': 'Recipe',
    name,
    recipeIngredient: [`500 g ${main}`, '1 onion', '2 tbsp oil'],
    recipeInstructions: steps,
  });
  const titles = (...nodes: object[]) =>
    importAllFromHtml(ldScript(JSON.stringify({ '@graph': nodes }))).map((draft) => draft.title);

  it('gives every recipe that stands on the page in full', () => {
    expect(titles(recipe('Lentil Soup', 'lentils'), recipe('Bean Stew', 'beans'))).toEqual(['Lentil Soup', 'Bean Stew']);
  });

  it('leaves out teasers and the same recipe told twice', () => {
    const soup = recipe('Lentil Soup', 'lentils');
    expect(titles(soup, { '@type': 'Recipe', name: 'More soups' }, soup, { ...soup, name: 'Our Lentil Soup' })).toEqual([
      'Lentil Soup',
    ]);
  });

  it('prefers the recipe that is complete', () => {
    expect(titles({ ...recipe('Teaser', 'rice'), recipeInstructions: [] }, recipe('Bean Stew', 'beans'))).toEqual([
      'Bean Stew',
    ]);
  });
});

describe('parseDuration', () => {
  it('reads minutes, hours, days and seconds', () => {
    expect(parseDuration('PT30M')).toBe(30);
    expect(parseDuration('PT1H')).toBe(60);
    expect(parseDuration('PT1H30M')).toBe(90);
    expect(parseDuration('P1DT2H')).toBe(1560);
    expect(parseDuration('P0DT0H45M')).toBe(45);
    expect(parseDuration('pt20m')).toBe(20);
  });

  it('rounds a total under a minute up to one, and anything else to the nearest minute', () => {
    expect(parseDuration('PT45S')).toBe(1);
    expect(parseDuration('PT1M29S')).toBe(1);
    expect(parseDuration('PT1M30S')).toBe(2);
    expect(parseDuration('PT0.5H')).toBe(30);
  });

  it('is 0 for anything that is not a duration', () => {
    for (const value of ['', 'PT', 'P', '30 minutes', 'PT30', 'T30M', 'PT0M', undefined, null, 30, {}]) {
      expect(parseDuration(value)).toBe(0);
    }
  });
});

describe('parseYield', () => {
  it('takes the first positive whole number', () => {
    expect(parseYield(4)).toBe(4);
    expect(parseYield('4')).toBe(4);
    expect(parseYield('Serves 6')).toBe(6);
    expect(parseYield('4-6 servings')).toBe(4);
    expect(parseYield(['8 slices', '8'])).toBe(8);
    expect(parseYield('0 or 2')).toBe(2);
    expect(parseYield({ '@type': 'QuantitativeValue', value: 12 })).toBe(12);
  });

  it('counts in dozens and in words', () => {
    expect(parseYield('One dozen')).toBe(12);
    expect(parseYield('about 2 dozen cookies')).toBe(24);
    expect(parseYield('half a dozen')).toBe(6);
    expect(parseYield('2 Dutzend')).toBe(24);
    expect(parseYield('Yarım düzine')).toBe(6);
    expect(parseYield('Four servings')).toBe(4);
    expect(parseYield('vier Portionen')).toBe(4);
    expect(parseYield('dört kişilik')).toBe(4);
  });

  it('counts the people or the pieces, and not the cakes or the size of the tin', () => {
    expect(parseYield('1 Blech (20 Stück)')).toBe(20);
    expect(parseYield('1 loaf, 12 slices')).toBe(12);
    expect(parseYield('12 muffins')).toBe(12);
    for (const value of ['1 cake', '2 loaves', '1 Kuchen (26er Springform)', '9-inch pie', '9x13 inch pan', '750 g']) {
      expect(parseYield(value), value).toBeNull();
    }
    // Some plugins repeat the number on its own.
    expect(parseYield(['500', '500 g'])).toBeNull();
    expect(parseYield(['6', '6 servings (500 g)'])).toBe(6);
  });

  it('is not misled by what the line says about one serving', () => {
    expect(parseYield('Serves 4 to 6, depending on portion size')).toBe(4);
    expect(parseYield(['4', '4-6 depending on serving size'])).toBe(4);
    expect(parseYield('Serves 8 (one slice per person)')).toBe(8);
    expect(parseYield('Makes 12 (one serving = 2 cookies)')).toBe(12);
    expect(parseYield('on iki kişilik')).toBe(12);
  });

  it('is null when nothing is said', () => {
    for (const value of [undefined, null, '', 'a loaf', 0, -3, NaN, [], ['some']]) {
      expect(parseYield(value)).toBeNull();
    }
  });
});

describe('cleanText', () => {
  it('decodes named and numeric entities', () => {
    expect(cleanText('Fish &amp; chips')).toBe('Fish & chips');
    expect(cleanText('&lt;3 &gt; &quot;x&quot; &#39;y&#39; &apos;z&apos;')).toBe('<3 > "x" \'y\' \'z\'');
    expect(cleanText('Mum&#8217;s and Dad&#x2019;s')).toBe('Mum’s and Dad’s');
    expect(cleanText('a&nbsp;b')).toBe('a b');
  });

  it('decodes only once', () => {
    expect(cleanText('&amp;lt;')).toBe('&lt;');
  });

  it('strips tags, keeping words apart where a block ended', () => {
    expect(cleanText('<p>One</p><p>Two <b>bold</b>.</p>')).toBe('One Two bold.');
    expect(cleanText('Line<br/>break')).toBe('Line break');
  });

  it('strips tags that arrived escaped', () => {
    expect(cleanText('&lt;p&gt;Eine Suppe.&lt;/p&gt;')).toBe('Eine Suppe.');
  });

  it('keeps a lone less-than sign', () => {
    expect(cleanText('Bake at < 200 °C')).toBe('Bake at < 200 °C');
  });

  it('tidies whitespace and turns non-text into nothing', () => {
    expect(cleanText('  a \n\t b  ')).toBe('a b');
    expect(cleanText(12)).toBe('12');
    expect(cleanText(undefined)).toBe('');
    expect(cleanText({ text: 'x' })).toBe('');
  });
});

describe('parseInstructions', () => {
  it('splits a single string on line breaks', () => {
    expect(parseInstructions('Mix.\n\nBake.\r\nCool.')).toEqual(['Mix.', 'Bake.', 'Cool.']);
  });

  it('splits a single line on numbered markers', () => {
    expect(parseInstructions('1. Mix. 2. Bake.')).toEqual(['Mix.', 'Bake.']);
    expect(parseInstructions('1) Mix. 2) Bake. 3) Eat.')).toEqual(['Mix.', 'Bake.', 'Eat.']);
  });

  it('does not split a sentence that merely contains a number and a full stop', () => {
    expect(parseInstructions('Bake for 1.5 hours, then add 2. Serve.')).toEqual(['Bake for 1.5 hours, then add 2. Serve.']);
  });

  it('drops numbering in front of lines', () => {
    expect(parseInstructions('1. Mix.\n2. Bake.')).toEqual(['Mix.', 'Bake.']);
  });

  it('splits on HTML line breaks and paragraphs', () => {
    expect(parseInstructions('<p>Mix.</p><p>Bake.</p>')).toEqual(['Mix.', 'Bake.']);
  });

  it('reads an array of strings', () => {
    expect(parseInstructions(['Mix.', ' ', 'Bake &amp; cool.'])).toEqual(['Mix.', 'Bake & cool.']);
  });

  it('reads HowToStep objects by text, falling back to name', () => {
    expect(
      parseInstructions([
        { '@type': 'HowToStep', text: 'Mix.', name: 'Mix' },
        { '@type': 'HowToStep', name: 'Bake.' },
        { '@type': 'HowToStep', text: '' },
      ]),
    ).toEqual(['Mix.', 'Bake.']);
  });

  it('flattens sections without turning their headings into steps', () => {
    expect(
      parseInstructions([
        { '@type': 'HowToSection', name: 'Dough', itemListElement: [{ '@type': 'HowToStep', text: 'Knead.' }] },
        { '@type': 'HowToSection', name: 'Filling', itemListElement: [{ text: 'Stir.' }, { text: 'Fill.' }] },
      ]),
    ).toEqual(['Knead.', 'Stir.', 'Fill.']);
  });

  it('reads a single step object', () => {
    expect(parseInstructions({ '@type': 'HowToStep', text: 'Only step.' })).toEqual(['Only step.']);
  });

  it('is empty for nothing usable', () => {
    expect(parseInstructions(undefined)).toEqual([]);
    expect(parseInstructions('')).toEqual([]);
    expect(parseInstructions(42)).toEqual([]);
  });
});
