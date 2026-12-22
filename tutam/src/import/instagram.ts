/**
 * Instagram: the caption of a public reel or post.
 *
 * It is read from the page Instagram offers for showing a post on other sites.
 * That page is small, asks nobody to sign in, and holds the whole caption with
 * its line breaks. Should it come without words, the post's own page is asked
 * once: it has the caption in the tag that previews use, `NAME on Instagram:
 * "CAPTION"`. Where a login page appears, the app stops and says so.
 */

import { decodeEntities } from '../logic/page/html';
import { metaContent } from './meta';
import { parseUrl } from './links';
import type { Page, PostReader } from './post';

/** `NAME on Instagram: "CAPTION"` in any language: what stands between the first `: "` and the last quote. */
function captionFromTitle(page: Page): string | null {
  const title = metaContent(page.text, 'og:title') ?? '';
  return /^[\s\S]*?: ["“„«]([\s\S]*)["”“»]\s*$/.exec(title)?.[1]?.trim() ?? null;
}

/** The caption on the page for embedding, below the name of the account. */
export function captionFromEmbed(html: string): string | null {
  const open = '<div class="Caption">';
  const start = html.indexOf(open);
  if (start < 0) return null;
  const rest = html.slice(start + open.length);
  const end = rest.search(/<div|<\/div>/);
  const text = rest
    .slice(0, end < 0 ? undefined : end)
    .replace(/<a class="CaptionUsername"[^>]*>[\s\S]*?<\/a>/, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '');
  return decodeEntities(text).trim();
}

/** The login page, a busy hour, or a service that is down: nothing to get around. */
const isRefused = (page: Page) =>
  page.status === 403 || page.status === 429 || page.status >= 500 || /\/accounts\/login/.test(page.url);

const codeOf = (address: string) => /\/(?:p|reel|tv)\/([\w-]+)/.exec(address)?.[1];

export const instagram: PostReader = {
  address(link) {
    const url = parseUrl(link);
    // The login page knows which post it stands in front of.
    const next = url?.pathname.startsWith('/accounts/login') ? url.searchParams.get('next') : null;
    if (next) return instagram.address(next.startsWith('/') ? `https://www.instagram.com${next}` : next);
    // "Share" links do not say which post they mean; the address they lead to does.
    const share = /^\/share\/(?:(?:p|reel)\/)?[\w-]+/.exec(url?.pathname ?? '');
    if (share) return `https://www.instagram.com${share[0]}/`;
    // /p/ID, /reel/ID, /reels/ID and /tv/ID, each also below /<user>/.
    const post = /^\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/.exec(url?.pathname ?? '');
    return post ? `https://www.instagram.com/${post[1] === 'reels' ? 'reel' : post[1]}/${post[2]}/` : null;
  },

  async read(address, load) {
    let there = address;
    if (!codeOf(there)) {
      const end = await load(address, undefined, (to) => codeOf(to) !== undefined);
      if (end.status === 404) return 'gone';
      if (isRefused(end)) return 'closed';
      there = instagram.address(end.url) ?? address;
    }
    const code = codeOf(there);
    if (!code) return 'closed';

    const embed = await load(`https://www.instagram.com/p/${code}/embed/captioned/`);
    if (isRefused(embed)) return 'closed';
    const embedded = captionFromEmbed(embed.text);
    if (embedded) return { title: '', text: embedded, address: there };

    const page = await load(there);
    if (isRefused(page)) return 'closed';
    const caption = captionFromTitle(page);
    // An open page without a caption is a private or a deleted post.
    if (caption === null) return 'gone';
    return caption ? { title: '', text: caption, address: there } : 'empty';
  },
};
