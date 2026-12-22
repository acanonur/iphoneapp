import { describe, expect, it } from 'vitest';
import { instagram } from '../src/import/instagram';
import type { LoadPage, Page } from '../src/import/post';
import { tiktok } from '../src/import/tiktok';
import { readEmbed, x } from '../src/import/x';
import { youtube, youtubeId } from '../src/import/youtube';

/** An internet of a few made-up pages; it notes what was asked for. `isThere` is left to the test of the loader. */
function internet(answer: (address: string, language?: string) => Partial<Page> | undefined) {
  const asked: string[] = [];
  const load: LoadPage = async (address, language) => {
    asked.push(language ? `${address} (${language})` : address);
    const page = answer(address, language);
    if (!page) throw new Error(`Nobody asked for ${address}`);
    return { url: address, status: 200, text: '', ...page };
  };
  return { load, asked };
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/\n/g, '&#10;');

describe('YouTube', () => {
  const ID = 'Ab3_-xYz90Q';
  const watch = `https://www.youtube.com/watch?v=${ID}`;
  const page = (name: string, data: unknown) => `<html><script>var ${name} = ${JSON.stringify(data)};</script></html>`;
  const player = (title: string, shortDescription: string) =>
    page('ytInitialPlayerResponse', { videoDetails: { videoId: ID, title, shortDescription } });
  const display = (title: string, content: string, commandRuns: unknown[] = []) =>
    page('ytInitialData', {
      panels: [
        { videoDescriptionHeaderRenderer: { title: { runs: [{ text: title }] } } },
        { deep: { attributedDescriptionBodyText: { content, commandRuns } } },
      ],
    });
  const oembed = (title: string) => ({ text: JSON.stringify({ title }) });

  it('recognises a video in every shape a link has', () => {
    for (const link of [
      watch,
      `https://youtu.be/${ID}?si=abc&t=42`,
      `https://m.youtube.com/watch?list=PL1&v=${ID}#t=30`,
      `https://youtube.com/shorts/${ID}?feature=share`,
      `https://www.youtube.com/live/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://consent.youtube.com/m?continue=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D${ID}%26cbrd%3D1&gl=DE`,
    ]) {
      expect(youtubeId(link), link).toBe(ID);
    }
    for (const link of [
      'https://www.youtube.com/@channel',
      'https://www.youtube.com/playlist?list=PLv9N1Sc9pVKB4HS85Tvcq7ysgQAQadHrx',
      'https://www.youtube.com/watch?v=short',
      `https://example.com/watch?v=${ID}`,
    ]) {
      expect(youtubeId(link), link).toBeNull();
    }
    expect(youtube.address(`https://youtube.com/shorts/${ID}?si=x`)).toBe(`https://www.youtube.com/shorts/${ID}`);
    expect(youtube.address(`https://youtu.be/${ID}?si=x`)).toBe(watch);
  });

  it('reads the author’s own text with one request', async () => {
    const net = internet(() => ({ text: player('Plum cake', 'Ingredients:\n200 g flour "type 405"') }));
    expect(await youtube.read(watch, net.load)).toEqual({
      title: 'Plum cake',
      text: 'Ingredients:\n200 g flour "type 405"',
    });
    expect(net.asked).toEqual([`https://m.youtube.com/watch?v=${ID}`]);
  });

  it('reads the copy for display, with whole links instead of shortened ones', async () => {
    const content = 'Recipe: www.example.com/plu...\n#cake 2:15';
    const address = 'https://www.youtube.com/redirect?event=d&q=https%3A%2F%2Fwww.example.com%2Fplum-cake&v=1';
    const runs = [
      { startIndex: 8, length: 22, onTap: { innertubeCommand: { urlEndpoint: { url: address } } } },
      {
        startIndex: 31,
        length: 5,
        onTap: { innertubeCommand: { urlEndpoint: { url: 'https://www.youtube.com/hashtag/cake' } } },
      },
    ];
    const net = internet((asked) =>
      /oembed/.test(asked) ? oembed('Plum cake') : { text: display('Plum cake', content, runs) },
    );
    expect(await youtube.read(watch, net.load)).toEqual({
      title: 'Plum cake',
      text: 'Recipe: https://www.example.com/plum-cake\n#cake 2:15',
    });
  });

  it('understands the escaped form phones get', async () => {
    const json = JSON.stringify({ videoDetails: { title: 'Kısır', shortDescription: 'Malzemeler\n"ince" bulgur' } });
    const escaped = json.replace(/\\/g, '\\\\').replace(/[{}"[\]]/g, (c) => `\\x${c.charCodeAt(0).toString(16)}`);
    const net = internet(() => ({ text: `<script>var ytInitialPlayerResponse = '${escaped}';</script>` }));
    expect(await youtube.read(watch, net.load)).toEqual({ title: 'Kısır', text: 'Malzemeler\n"ince" bulgur' });
  });

  it('notices a machine’s translation and asks for the original', async () => {
    const net = internet((asked, language) =>
      /oembed/.test(asked)
        ? oembed('Üç Bardaklı Kek')
        : {
            text:
              language === 'tr'
                ? display('Üç Bardaklı Kek', '1 su bardağı süt')
                : display('Three Cup Cake', '1 cup milk'),
          },
    );
    expect(await youtube.read(watch, net.load)).toEqual({ title: 'Üç Bardaklı Kek', text: '1 su bardağı süt' });
    expect(net.asked).toHaveLength(3);
  });

  it('says so when only the translation is to be had', async () => {
    const net = internet((asked) =>
      /oembed/.test(asked) ? oembed('Omas Apfelkuchen') : { text: display('Grandma’s Apple Pie', '1 cup milk') },
    );
    expect(await youtube.read(watch, net.load)).toEqual({
      title: 'Omas Apfelkuchen',
      text: '1 cup milk',
      translated: true,
    });
  });

  it('is left with the title in front of a consent page or a check for robots', async () => {
    for (const wall of [
      { status: 429, url: 'https://www.google.com/sorry/index?continue=x' },
      { url: 'https://consent.youtube.com/m?continue=x', text: '<title>Before you continue</title>' },
    ]) {
      const net = internet((asked) => (/oembed/.test(asked) ? oembed('Plum cake') : wall));
      expect(await youtube.read(watch, net.load)).toEqual({ title: 'Plum cake', text: '', closed: true });
    }
  });

  it('tells a missing video from one without a description', async () => {
    const gone = internet((asked) =>
      /oembed/.test(asked) ? { status: 404, text: 'Not Found' } : { text: '<html></html>' },
    );
    expect(await youtube.read(watch, gone.load)).toBe('gone');
    const wordless = internet((asked) =>
      /oembed/.test(asked) ? oembed('Plum cake') : { text: player('Plum cake', '') },
    );
    expect(await youtube.read(watch, wordless.load)).toEqual({ title: 'Plum cake', text: '' });
  });
});

describe('Instagram', () => {
  const post = 'https://www.instagram.com/reel/Cab_c-1/';
  const embed = 'https://www.instagram.com/p/Cab_c-1/embed/captioned/';
  const share = 'https://www.instagram.com/share/BAxyz/';
  const caption = 'Fırında "çıtır" patates\n\nMalzemeler: 3 patates & tuz';
  const embedded = {
    text: `<div class="Caption"><a class="CaptionUsername" href="#">some.cook</a><br/><br />${escape(caption).replace(/&#10;/g, '<br />')}<div class="CaptionComments">9 comments</div></div>`,
  };
  const page = (wrapper: (text: string) => string) => ({
    text: `<meta property="og:title" content="${escape(wrapper(caption))}" />`,
  });
  const login = { status: 429, url: 'https://www.instagram.com/accounts/login/?next=%2Freel%2FCab_c-1%2F' };

  it('reduces the shapes of its links to the post', () => {
    expect(instagram.address('https://www.instagram.com/reels/Cab_c-1/?igsh=x')).toBe(post);
    expect(instagram.address('https://instagram.com/some.cook/p/Cab_c-1/?img_index=2')).toBe(
      'https://www.instagram.com/p/Cab_c-1/',
    );
    expect(instagram.address('https://www.instagram.com/share/reel/BAxyz')).toBe(
      'https://www.instagram.com/share/reel/BAxyz/',
    );
    expect(instagram.address('https://www.instagram.com/accounts/login/?next=%2Freel%2FCab_c-1%2F&source=x')).toBe(
      post,
    );
    expect(instagram.address('https://www.instagram.com/some.cook/')).toBeNull();
    expect(instagram.address('https://www.instagram.com/stories/some.cook/123/')).toBeNull();
  });

  it('reads the page for embedding, and nothing else when that has the caption', async () => {
    const net = internet((asked) => (asked === embed ? embedded : undefined));
    expect(await instagram.read(post, net.load)).toEqual({ title: '', text: caption, address: post });
    expect(net.asked).toEqual([embed]);
  });

  it('finds the caption in the title of the post, in whatever language the wrapper is', async () => {
    for (const wrapper of [
      (text: string) => `Some Cook on Instagram: "${text}"`,
      (text: string) => `Some Cook, Instagram: "${text}"`,
      (text: string) => `Some Cook auf Instagram: „${text}“`,
    ]) {
      const net = internet((asked) => (asked === embed ? {} : page(wrapper)));
      expect(await instagram.read(post, net.load)).toEqual({ title: '', text: caption, address: post });
      expect(net.asked).toEqual([embed, post]);
    }
  });

  it('asks only where a share link leads, and stops when a login page stands there', async () => {
    const net = internet((asked) => ({ [share]: { url: `${post}?x=1` }, [embed]: embedded })[asked]);
    expect(await instagram.read(share, net.load)).toEqual({ title: '', text: caption, address: post });
    expect(net.asked).toEqual([share, embed]);
    for (const end of [login, { url: 'https://www.instagram.com/' }]) {
      const wall = internet(() => end);
      expect(await instagram.read(share, wall.load)).toBe('closed');
      expect(wall.asked).toEqual([share]);
    }
  });

  it('stops at a wall, and tells it from a private post', async () => {
    for (const wall of [login, { status: 403 }, { status: 502 }]) {
      const net = internet(() => wall);
      expect(await instagram.read(post, net.load)).toBe('closed');
      expect(net.asked).toEqual([embed]);
    }
    const secret = internet(() => ({ text: '<title>Instagram</title>' }));
    expect(await instagram.read(post, secret.load)).toBe('gone');
    const wordless = internet(() => ({ text: '<meta property="og:title" content="A on Instagram: &quot;&quot;" />' }));
    expect(await instagram.read(post, wordless.load)).toBe('empty');
  });
});

describe('TikTok', () => {
  const post = 'https://www.tiktok.com/@some.cook/video/7300000000000000001';
  const page = (detail: unknown) => ({
    text: `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': detail } })}</script>`,
  });
  const item = (itemStruct: unknown) => page({ itemInfo: { itemStruct } });

  it('reduces the shapes of its links to the post', () => {
    expect(tiktok.address(`${post}?_r=1&_t=x`)).toBe(post);
    expect(tiktok.address('https://www.tiktok.com/@some.cook/photo/73')).toBe(
      'https://www.tiktok.com/@some.cook/video/73',
    );
    expect(tiktok.address('https://vm.tiktok.com/ZNabc/')).toBe('https://vm.tiktok.com/ZNabc/');
    expect(tiktok.address('https://www.tiktok.com/t/ZTabc/')).toBe('https://www.tiktok.com/t/ZTabc/');
    expect(tiktok.address('https://www.tiktok.com/@some.cook')).toBeNull();
    expect(tiktok.address('https://www.tiktok.com/')).toBeNull();
  });

  it('reads the caption line by line, not the copy without line breaks', async () => {
    const net = internet(() => ({
      url: `${post}?_r=1`,
      ...item({
        desc: 'Kek 3 yumurta 1 su bardağı şeker',
        contents: [{ desc: 'Kek' }, { desc: '' }, { desc: '3 yumurta' }, { desc: '1 su bardağı şeker' }],
      }),
    }));
    expect(await tiktok.read('https://vm.tiktok.com/ZNabc/', net.load)).toEqual({
      title: '',
      text: 'Kek\n\n3 yumurta\n1 su bardağı şeker',
      address: post,
    });
  });

  it('opens the video behind a photo post', async () => {
    const net = internet((asked) =>
      /video/.test(asked) ? item({ desc: 'Plum cake' }) : { url: 'https://www.tiktok.com/@some.cook/photo/73?x=1' },
    );
    expect(await tiktok.read('https://vm.tiktok.com/ZNabc/', net.load)).toMatchObject({ text: 'Plum cake' });
    expect(net.asked).toHaveLength(2);
  });

  it('stops at every wall and says which it was', async () => {
    const answers: [Partial<Page>, string][] = [
      [{ url: 'https://www.tiktok.com/login?redirect_url=x' }, 'closed'],
      [{ text: 'Please wait...' }, 'closed'],
      [item({ desc: '', isContentClassified: true }), 'closed'],
      [{ url: 'https://www.tiktok.com/' }, 'gone'],
      [page({ statusCode: 10204 }), 'gone'],
      [item({ desc: ' ' }), 'empty'],
    ];
    for (const [answer, refusal] of answers) {
      const net = internet(() => answer);
      expect(await tiktok.read(post, net.load)).toBe(refusal);
      expect(net.asked).toHaveLength(1);
    }
  });
});

describe('X', () => {
  const embed = (words: string) =>
    `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">${words}</p>&mdash; Some Cook</blockquote>`;

  it('finds the number of a post in its link', () => {
    expect(x.address('https://x.com/some_cook/status/1700000000000000001?s=20')).toBe(
      'https://x.com/i/status/1700000000000000001',
    );
    expect(x.address('https://twitter.com/i/web/status/17')).toBe('https://x.com/i/status/17');
    expect(x.address('https://x.com/some_cook')).toBeNull();
  });

  it('reads the words with their line breaks, and the links in them', () => {
    const words =
      'Negroni &amp; ice<br>1 oz gin<br><br>More:<a href="https://t.co/Ab1">https://t.co/Ab1</a> <a href="https://t.co/Cd2">pic.twitter.com/Cd2</a>';
    expect(readEmbed(embed(words))).toEqual({
      title: '',
      text: 'Negroni & ice\n1 oz gin\n\nMore: https://t.co/Ab1 pic.twitter.com/Cd2',
      links: ['https://t.co/Ab1'],
    });
  });

  it('notices where a long post was cut, but not the author’s own dots', () => {
    const long = `Ingredients<br>${'200 g flour<br>'.repeat(22)}2…`;
    expect(readEmbed(embed(long))?.cut).toBe(true);
    expect(readEmbed(embed(`${long} <a href="https://t.co/x">pic.twitter.com/x</a>`))?.cut).toBe(true);
    expect(readEmbed(embed('Dinner is ready…'))?.cut).toBeUndefined();
  });

  it('understands the ways it says no', async () => {
    const read = (page: Partial<Page>) => x.read('https://x.com/i/status/17', internet(() => page).load);
    expect(await read({ status: 404, text: '<html>Not here</html>' })).toBe('gone');
    expect(await read({ status: 403, text: '{"error":"Sorry"}' })).toBe('gone');
    expect(await read({ text: '<html>Something went wrong</html>' })).toBe('closed');
    expect(await read({ text: JSON.stringify({ html: embed('') }) })).toBe('empty');
  });
});
