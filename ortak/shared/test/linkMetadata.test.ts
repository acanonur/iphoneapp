import { describe, expect, it } from 'vitest';
import { extractMetadata, siteNameOf } from '../src/linkMetadata.js';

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
