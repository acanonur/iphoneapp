import { afterEach, describe, expect, it } from 'vitest';
import { choose, findRecipe } from '../src/import/findRecipe';
import type { LoadPage, Page } from '../src/import/post';
import { READS, servicesRead } from '../src/import/switches';

const WHOLE = `Plum cake

Ingredients:
200 g flour
150 g sugar
3 eggs
500 g plums

Method:
1. Beat the eggs with the sugar.
2. Fold in the flour and pour into a tin.
3. Add the plums and bake for 40 minutes.`;
const LIST = WHOLE.slice(0, WHOLE.indexOf('Method'));

const recipePage = (name: string, steps: string[] = ['Mix everything.', 'Bake for 40 minutes.']) =>
  `<html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name,
    recipeIngredient: ['200 g flour', '3 eggs', '500 g plums'],
    recipeInstructions: steps.map((text) => ({ '@type': 'HowToStep', text })),
    recipeYield: '8',
  })}</script></head><body></body></html>`;

const video = (title: string, shortDescription: string) =>
  `<script>var ytInitialPlayerResponse = ${JSON.stringify({ videoDetails: { title, shortDescription } })};</script>`;
const VIDEO = 'https://www.youtube.com/watch?v=Ab3_-xYz90Q';
const VIDEO_PAGE = 'https://m.youtube.com/watch?v=Ab3_-xYz90Q';

/** An internet of these pages only; everything else is out of reach. */
function internet(pages: Record<string, string | Partial<Page>>) {
  const asked: string[] = [];
  const load: LoadPage = async (address) => {
    asked.push(address);
    const page = pages[address];
    if (page === undefined) throw new Error('No connection');
    return { url: address, status: 200, text: '', ...(typeof page === 'string' ? { text: page } : page) };
  };
  return { load, asked };
}

describe('findRecipe, with what came along', () => {
  it('reads a copied text on the phone, without a single request', async () => {
    const net = internet({});
    const found = await findRecipe({ text: `${WHOLE}\n\nMore: https://example.com/recipes` }, net.load);
    expect(found).toMatchObject({ title: 'Plum cake', source: null, problems: [] });
    expect(found.draft?.ingredients).toEqual(['200 g flour', '150 g sugar', '3 eggs', '500 g plums']);
    expect(found.draft?.steps).toHaveLength(3);
    expect(net.asked).toEqual([]);
  });

  it('knows where a copied text stood when its link is on a line of its own', async () => {
    const source = async (text: string) => (await findRecipe({ text }, internet({}).load)).source;
    expect(await source(`${WHOLE}\nhttps://www.instagram.com/reel/Cab/?igsh=x`)).toBe(
      'https://www.instagram.com/reel/Cab/',
    );
    expect(await source(`https://youtu.be/Ab3_-xYz90Q?si=x\n\n${WHOLE}`)).toBe(VIDEO);
    expect(await source(`${WHOLE}\nWatch next: https://youtu.be/Ab3_-xYz90Q`)).toBeNull();
  });

  it('reads a page shared from Safari, without asking the site again', async () => {
    const net = internet({});
    const url = 'https://example.com/plum-cake?utm_source=x';
    const found = await findRecipe({ url, title: 'Plum cake | Example', html: recipePage('Plum cake') }, net.load);
    expect(found).toMatchObject({ title: 'Plum cake', source: 'https://example.com/plum-cake', problems: [] });
    expect(net.asked).toEqual([]);
  });

  it('prefers the words someone marked on that page', async () => {
    const page = { url: 'https://example.com/plum-cake', html: recipePage('Another cake') };
    const found = await findRecipe({ ...page, text: WHOLE }, internet({}).load);
    expect(found).toMatchObject({ title: 'Plum cake', source: page.url, problems: [] });
  });

  it('does not send anyone back to Safari when the site refuses the app', async () => {
    const url = 'https://example.com/plum-cake';
    const html = '<html><head><title>Our garden</title></head><body><p>Nothing to cook here.</p></body></html>';
    const found = await findRecipe({ url, title: 'Our garden', html }, internet({ [url]: { status: 403 } }).load);
    expect(found).toMatchObject({ draft: null, title: 'Our garden', source: url, problems: ['nothing'] });
  });

  it('asks the site when the shared page holds only half', async () => {
    const url = 'https://example.com/plum-cake';
    const net = internet({ [url]: recipePage('Plum cake') });
    const found = await findRecipe({ url, html: recipePage('Plum cake', []) }, net.load);
    expect(found.draft?.steps).toHaveLength(2);
    expect(found.problems).toEqual([]);
  });

  it('keeps that half when the site cannot be reached', async () => {
    const found = await findRecipe(
      { url: 'https://example.com/plum-cake', html: recipePage('Plum cake', []) },
      internet({}).load,
    );
    expect(found.draft?.ingredients).toHaveLength(3);
    expect(found).toMatchObject({ source: 'https://example.com/plum-cake', problems: ['noSteps'] });
  });
});

describe('findRecipe, with a link to a post', () => {
  it('reads the description of a video', async () => {
    const net = internet({ [VIDEO_PAGE]: video('PLUM CAKE 🍰 | Easy recipe #shorts', WHOLE) });
    const found = await findRecipe({ text: 'Try this! https://youtu.be/Ab3_-xYz90Q?si=x' }, net.load);
    expect(found).toMatchObject({ title: 'Plum cake', source: VIDEO, platform: 'youtube', problems: [] });
    expect(found.via).toBeUndefined();
  });

  it('follows the link to the written recipe, and remembers the video', async () => {
    const text =
      'Printable recipe: https://example.com/plum-cake\nMy pans: https://example.com/shop\nhttps://instagram.com/example';
    const net = internet({
      [VIDEO_PAGE]: video('Plum cake', text),
      'https://example.com/plum-cake': {
        url: 'https://example.com/plum-cake/?utm_medium=yt',
        text: recipePage('Plum cake'),
      },
    });
    const found = await findRecipe({ url: VIDEO }, net.load);
    expect(found).toMatchObject({
      title: 'Plum cake',
      source: 'https://example.com/plum-cake/',
      via: VIDEO,
      problems: [],
    });
    expect(net.asked).toHaveLength(2);
  });

  it('keeps the ingredients of the post when no link has more', async () => {
    const net = internet({
      [VIDEO_PAGE]: video(
        'Plum cake',
        `${LIST}\nRecipe: https://example.com/plum-cake\nPlum cake: https://example.com/plum-cake-2`,
      ),
      'https://example.com/plum-cake': '<html><title>Our shop</title></html>',
    });
    const found = await findRecipe({ url: VIDEO }, net.load);
    expect(found.draft?.ingredients).toHaveLength(4);
    expect(found).toMatchObject({ source: VIDEO, problems: ['noSteps'] });
    expect(net.asked).toHaveLength(3);
  });

  it('opens three links at the most', async () => {
    const links = [1, 2, 3, 4, 5].map((n) => `Recipe: https://example.com/plum-cake-${n}`).join('\n');
    const net = internet({ [VIDEO_PAGE]: video('Plum cake', links) });
    const found = await findRecipe({ url: VIDEO }, net.load);
    expect(net.asked).toHaveLength(4);
    expect(found).toMatchObject({ draft: null, title: 'Plum cake', source: VIDEO, problems: ['nothing'] });
  });

  it('keeps title and link when the service shows nothing but a wall', async () => {
    const net = internet({
      [VIDEO_PAGE]: { status: 429 },
      [`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(VIDEO)}`]: '{"title":"Plum cake"}',
    });
    expect(await findRecipe({ url: VIDEO }, net.load)).toMatchObject({
      draft: null,
      title: 'Plum cake',
      source: VIDEO,
      problems: ['closed'],
    });
  });

  it('names a post without a recipe after its first line', async () => {
    const net = internet({
      'https://www.instagram.com/p/Cab/embed/captioned/':
        '<div class="Caption">Sundays are for baking 🥐 #baking<br />Link in bio!</div>',
    });
    const found = await findRecipe({ url: 'https://www.instagram.com/p/Cab/?igsh=x' }, net.load);
    expect(found).toMatchObject({
      draft: null,
      title: 'Sundays are for baking',
      source: 'https://www.instagram.com/p/Cab/',
      problems: ['nothing'],
    });
    expect(found.text).toContain('Link in bio!');
  });

  it('says that a long post on X was cut, unless its link has the whole recipe', async () => {
    const words = (link: string) => `Plum cake<br>Ingredients<br>${'200 g flour<br>'.repeat(20)}50 g su…${link}`;
    const ask = 'https://publish.x.com/oembed?omit_script=1&dnt=true&url=https%3A%2F%2Fx.com%2Fi%2Fstatus%2F17';
    const post = (link: string) => ({ [ask]: JSON.stringify({ html: `<p>${words(link)}</p>` }) });
    const cut = await findRecipe({ url: 'https://x.com/a/status/17' }, internet(post('')).load);
    expect(cut.problems).toEqual(['cut', 'noSteps']);
    const net = internet({
      ...post(' https://t.co/Ab1'),
      'https://t.co/Ab1': { url: 'https://example.com/plum-cake', text: recipePage('Plum cake') },
    });
    expect(await findRecipe({ url: 'https://x.com/a/status/17' }, net.load)).toMatchObject({
      source: 'https://example.com/plum-cake',
      via: 'https://x.com/i/status/17',
      problems: [],
    });
  });

  it('asks nobody about a service that is closed, or a link that leads to no post', async () => {
    const net = internet({});
    expect((await findRecipe({ url: 'https://www.facebook.com/reel/17' }, net.load)).problems).toEqual(['closed']);
    expect((await findRecipe({ url: 'https://www.instagram.com/some.cook/' }, net.load)).problems).toEqual([
      'unsupported',
    ]);
    expect(net.asked).toEqual([]);
  });
});

describe('findRecipe, with a service switched off', () => {
  const before = { ...READS };
  afterEach(() => void Object.assign(READS, before));

  it('no longer lists it among those that work', () => {
    expect(servicesRead()).toBe('YouTube, Instagram, TikTok, X');
    READS.youtube = false;
    expect(servicesRead()).toBe('Instagram, TikTok, X');
  });

  it('asks only YouTube’s oEmbed service, and Instagram, TikTok and X nothing at all', async () => {
    Object.assign(READS, { youtube: false, instagram: false, tiktok: false, x: false });
    const oembed = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(VIDEO)}`;
    const net = internet({ [oembed]: '{"title":"Plum cake"}' });
    expect(await findRecipe({ url: VIDEO }, net.load)).toMatchObject({
      title: 'Plum cake',
      source: VIDEO,
      problems: ['closed'],
    });
    for (const url of [
      'https://www.instagram.com/p/Cab/',
      'https://www.tiktok.com/@a/video/17',
      'https://x.com/a/status/17',
    ]) {
      expect(await findRecipe({ url }, net.load)).toMatchObject({ draft: null, problems: ['closed'] });
    }
    expect(net.asked).toEqual([oembed]);
  });
});

describe('findRecipe, with any other link', () => {
  const url = 'https://example.com/plum-cake';
  const ask = (page: string | Partial<Page>) =>
    findRecipe({ text: 'example.com/plum-cake' }, internet({ [url]: page }).load);

  it('reads the recipe on the page', async () => {
    const found = await ask(recipePage('Plum cake'));
    expect(found.draft).toMatchObject({
      title: 'Plum cake',
      servings: 8,
      steps: ['Mix everything.', 'Bake for 40 minutes.'],
    });
    expect(found).toMatchObject({ source: url, platform: 'web', problems: [] });
  });

  it('offers every recipe of a page that holds several', async () => {
    const dish = (name: string, fruit: string) =>
      `<h2>${name} Tarifi</h2><p><b>Malzemeler</b></p><ul><li>5 adet limon</li><li>1 su bardağı ${fruit}</li><li>2 litre su</li></ul>
       <p><b>Yapılışı</b></p><p>Limonları sıkıp ${fruit} ve suyla karıştırın, sonra soğutun.</p>`;
    const html = `<h1>Yaz İçecekleri</h1>${dish('Çilekli Limonata', 'çilek')}${dish('Naneli Limonata', 'nane')}`;
    const url = 'https://example.com/limonata';
    const found = await findRecipe({ url }, internet({ [url]: html }).load);
    expect(found.title).toBe('Çilekli Limonata');
    expect(found.choices?.map((draft) => draft.title)).toEqual(['Çilekli Limonata', 'Naneli Limonata']);
    expect(choose(found, found.choices![1]!)).toMatchObject({
      title: 'Naneli Limonata',
      draft: { ingredients: ['5 adet limon', '1 su bardağı nane', '2 litre su'] },
      source: url,
      problems: [],
    });
  });

  it('says why there is nothing', async () => {
    expect(await ask({ status: 403, text: '<title>Just a moment...</title>' })).toMatchObject({
      source: url,
      problems: ['closed'],
    });
    expect(await ask({ status: 404, text: '<title>Not found</title>' })).toMatchObject({ problems: ['gone'] });
    expect(await ask({ status: 502 })).toMatchObject({ problems: ['offline'] });
    expect(await ask({ text: '' })).toMatchObject({ problems: ['unsupported'] });
    expect(await ask('<title>My garden &amp; me</title><p>Hello.</p>')).toMatchObject({
      title: 'My garden & me',
      source: url,
      problems: ['nothing'],
    });
    expect(await findRecipe({ url }, internet({}).load)).toMatchObject({ source: url, problems: ['offline'] });
  });

  it('keeps the link it was given when that ends at a sign-in or at an index', async () => {
    const signIn = { url: 'https://example.com/login?next=%2Fplum-cake', text: '<title>Sign in</title>' };
    expect(await ask(signIn)).toMatchObject({ title: '', source: url, problems: ['closed'] });
    const index = { url: 'https://example.com/recipes', text: '<title>All recipes</title><p>Our newest ones.</p>' };
    expect(await ask(index)).toMatchObject({ source: url, problems: ['nothing'] });
    expect(await ask({ url: 'https://example.com/film.mp4', text: '' })).toMatchObject({
      source: url,
      problems: ['unsupported'],
    });
  });

  it('leaves a pin to the browser, where the page of the recipe is a tap away', async () => {
    const net = internet({});
    for (const pin of ['https://pin.it/abc', 'https://www.pinterest.com/pin/17/', 'https://tr.pinterest.com/pin/17/']) {
      expect(await findRecipe({ url: pin }, net.load)).toMatchObject({
        source: pin,
        platform: 'web',
        problems: ['closed'],
      });
    }
    expect(net.asked).toEqual([]);
  });

  it('recognises a post behind a short link', async () => {
    const net = internet({
      'https://bit.ly/abc': { url: VIDEO, text: '<html></html>' },
      [VIDEO_PAGE]: video('Plum cake', WHOLE),
    });
    expect(await findRecipe({ url: 'https://bit.ly/abc' }, net.load)).toMatchObject({
      title: 'Plum cake',
      source: VIDEO,
      platform: 'youtube',
    });
  });

  it('reads a post that a small service puts into the description of its page', async () => {
    const text = WHOLE.replace(/\n/g, '&#10;');
    const found = await ask(
      `<meta property="og:title" content="Some Cook"><meta property="og:description" content="${text}">`,
    );
    expect(found).toMatchObject({ title: 'Plum cake', problems: [] });
    expect(found.draft?.steps).toHaveLength(3);
  });
});

describe('findRecipe, with words that are no recipe', () => {
  it('says so, and gives them back', async () => {
    const text = 'Dinner at eight, bring wine.';
    expect(await findRecipe({ text }, internet({}).load)).toEqual({
      draft: null,
      title: 'Dinner at eight, bring wine',
      source: null,
      platform: 'web',
      text,
      problems: ['nothing'],
    });
  });

  it('finds the link to a post in a long message', async () => {
    const text = `Hello dear, ${'I saw this and had to think of you and of last summer at the lake. '.repeat(4)}\n${VIDEO}\nHugs!`;
    const net = internet({ [VIDEO_PAGE]: video('Plum cake', WHOLE) });
    expect(await findRecipe({ text }, net.load)).toMatchObject({ title: 'Plum cake', source: VIDEO, problems: [] });
  });
});
