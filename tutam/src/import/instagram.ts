/**
 * Instagram: the caption of a public reel or post.
 *
 * The page puts the whole caption, with its line breaks, into the tag that
 * previews use: `NAME on Instagram: "CAPTION"`. Instagram sometimes answers
 * with its login page instead. Then the page made for embedding is asked once,
 * and after that the app gives up and says so.
 */

import { decodeEntities } from '../logic/page/html';
import { metaContent } from './meta';
import { parseUrl } from './links';
import type { Page, PostReader } from './post';

/** `NAME on Instagram: "CAPTION"` in any language: what stands between the first `: "` and the last quote. */
function captionFromTitle(title: string): string | null {
  return /^[\s\S]*?: ["“„«]([\s\S]*)["”“»]\s*$/.exec(title)?.[1] ?? null;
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

const isLogin = (page: Page) => page.status === 429 || /\/accounts\/login/.test(page.url);

export const instagram: PostReader = {
  address(link) {
    const url = parseUrl(link);
    // The login page knows which post it stands in front of.
    const next = url?.pathname.startsWith('/accounts/login') ? url.searchParams.get('next') : null;
    if (next) return instagram.address(next.startsWith('/') ? `https://www.instagram.com${next}` : next);
    // "Share" links do not say which post they mean; opening one does.
    const share = /^\/share\/(?:(?:p|reel)\/)?[\w-]+/.exec(url?.pathname ?? '');
    if (share) return `https://www.instagram.com${share[0]}/`;
    // /p/ID, /reel/ID, /reels/ID and /tv/ID, each also below /<user>/.
    const post = /^\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/.exec(url?.pathname ?? '');
    return post ? `https://www.instagram.com/${post[1] === 'reels' ? 'reel' : post[1]}/${post[2]}/` : null;
  },

  async read(address, load) {
    const page = await load(address);
    if (page.status === 404) return 'gone';
    // Where a /share/ link leads is known by now, even when the way there ended at the login page.
    const there = instagram.address(page.url) ?? address;
    const caption = isLogin(page) ? null : captionFromTitle(metaContent(page.text, 'og:title') ?? '');
    if (caption !== null) return caption.trim() ? { title: '', text: caption, address: there } : 'empty';

    const code = /\/(?:p|reel|tv)\/([\w-]+)/.exec(there)?.[1];
    if (!code) return 'closed';
    const embed = await load(`https://www.instagram.com/p/${code}/embed/captioned/`);
    const embedded = isLogin(embed) ? null : captionFromEmbed(embed.text);
    if (embedded) return { title: '', text: embedded, address: there };
    // An open page without a caption is a private or a deleted post. A login page may be either, or a busy hour.
    return isLogin(page) || isLogin(embed) ? 'closed' : 'gone';
  },
};
