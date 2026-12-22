/**
 * X: the text of a public post, from the service X offers for showing posts on
 * other pages. It needs no account, and hands out only the first 280
 * characters: a long post arrives cut, and the rest has to be copied by hand.
 */

import { decodeEntities } from '../logic/page/html';
import { parseUrl } from './links';
import type { Post, PostReader } from './post';

const PICTURE_LINK = /(?:\s*(?:https:\/\/t\.co\/\w+|pic\.twitter\.com\/\w+))+\s*$/;

/** The words of a post out of the HTML made for embedding it. */
export function readEmbed(html: string): Post | null {
  const words = /<p\b[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1];
  if (words === undefined) return null;
  const text = decodeEntities(words.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, ''))
    // The space in front of a link gets lost on the way.
    .replace(/(\S)(?=https:\/\/t\.co\/)/g, '$1 ')
    .trim();
  const said = text.replace(PICTURE_LINK, '');
  // The author may end a short post with "…"; X does it only where it cuts.
  const cut = said.endsWith('…') && said.length >= 260;
  // Every link in a post is a t.co address, which does not say where it leads.
  const links = text.match(/https:\/\/t\.co\/\w+/g) ?? [];
  return { title: '', text, links, ...(cut ? { cut } : {}) };
}

export const x: PostReader = {
  address(link) {
    const id = /\/status(?:es)?\/(\d+)/.exec(parseUrl(link)?.pathname ?? '')?.[1];
    return id ? `https://x.com/i/status/${id}` : null;
  },

  async read(address, load) {
    const page = await load(`https://publish.x.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(address)}`);
    if (page.status === 403 || page.status === 404) return 'gone';
    try {
      // Errors arrive as a web page, not as JSON.
      const { html } = JSON.parse(page.text) as { html?: unknown };
      const post = typeof html === 'string' ? readEmbed(html) : null;
      if (!post) return 'closed';
      return post.text ? post : 'empty';
    } catch {
      return 'closed';
    }
  },
};
