import { describe, expect, it } from 'vitest';
import { TEXT_LIMITS } from '../src/limits.js';
import { addressIn, extractMetadata, extractUrl, siteNameOf } from '../src/linkMetadata.js';

describe('extractMetadata', () => {
  it('prefers Open Graph tags and resolves a relative picture', () => {
    const meta = extractMetadata(
      `<title>Fallback</title>
       <meta property="og:title" content="The real title">
       <meta property="og:image" content="/cover.png">
       <meta property="og:site_name" content="Example">`,
      'https://example.com/article',
    );
    expect(meta).toEqual({
      url: 'https://example.com/article',
      title: 'The real title',
      description: null,
      imageUrl: 'https://example.com/cover.png',
      siteName: 'Example',
    });
  });

  it('takes no more than there is room for', () => {
    const meta = extractMetadata(
      `<title>${'t'.repeat(5000)}</title>
       <meta property="og:description" content="${'d'.repeat(5000)}">
       <meta property="og:site_name" content="${'s'.repeat(5000)}">`,
      'https://example.com',
    );
    const { title, description, siteName } = TEXT_LIMITS.links;
    expect([meta.title, meta.description, meta.siteName].map((text) => text?.length)).toEqual([title, description, siteName]);
  });

  it('leaves out a picture that is not at an address', () => {
    const pictureOf = (address: string) =>
      extractMetadata(`<meta property="og:image" content="${address}">`, 'https://example.com/a').imageUrl;
    expect(pictureOf('//cdn.example.com/x.png')).toBe('https://cdn.example.com/x.png');
    for (const address of ['data:image/png;base64,AAAA', 'javascript:alert(1)', 'http://', `/${'x'.repeat(5000)}`]) {
      expect(pictureOf(address)).toBeNull();
    }
  });

  it('survives a character reference that is not a character', () => {
    // One past the end of Unicode, which String.fromCodePoint refuses.
    const meta = extractMetadata('<title>A &#1114112; &#x110000; &#0; B</title>', 'https://example.com');
    expect(meta.title).toBe('A ? ? ? B');
  });

  it('does not throw when the address itself is unusable', () => {
    expect(extractMetadata('<title>Hi</title>', 'not a url')).toMatchObject({ title: 'Hi', siteName: null });
    expect(siteNameOf('https://www.example.com/x')).toBe('example.com');
    expect(siteNameOf('nonsense')).toBeNull();
  });
});

describe('finding the address in a text', () => {
  it('leaves out what belongs to the sentence', () => {
    for (const [text, url] of [
      ['Look: https://example.com/recipe.', 'https://example.com/recipe'],
      ['(see https://example.com/a), then call', 'https://example.com/a'],
      ['[https://example.com/a?b=1&c=2]:', 'https://example.com/a?b=1&c=2'],
      ['HTTPS://Example.com/A and https://example.com/b', 'HTTPS://Example.com/A'],
      ['https://en.wikipedia.org/wiki/Soup_(food)', 'https://en.wikipedia.org/wiki/Soup_(food)'],
      ['(https://en.wikipedia.org/wiki/Soup_(food)).', 'https://en.wikipedia.org/wiki/Soup_(food)'],
      ['no address here', null],
    ] as const) {
      expect(extractUrl(text), text).toBe(url);
    }
  });

  it('knows one that was typed without what goes in front', () => {
    expect(addressIn(' example.com/recipe ')).toBe('https://example.com/recipe');
    expect(addressIn('example.co.uk:8080')).toBe('https://example.co.uk:8080');
    expect(addressIn('Soup: https://example.com/recipe')).toBe('https://example.com/recipe');
    for (const text of ['', 'call mum', 'mum@example.com', 'Milk.', 'e.g.', '1.5 l milk', '12.50', 'tel:123.45']) {
      expect(addressIn(text), text).toBeNull();
    }
  });
});
