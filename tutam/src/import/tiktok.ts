/**
 * TikTok: the caption of a public video or photo post, from its page.
 *
 * The page holds its data as JSON in one script element. The caption is there
 * twice: once with its line breaks lost, once line by line. Only the second is
 * of any use for a recipe.
 */

import { parseUrl } from './links';
import type { PostReader } from './post';

interface Item {
  desc?: string;
  contents?: { desc?: string }[];
  isContentClassified?: boolean;
}
interface PageData {
  __DEFAULT_SCOPE__?: { 'webapp.video-detail'?: { statusCode?: number; itemInfo?: { itemStruct?: Item } } };
}

function pageData(html: string): PageData | null {
  const script = /<script[^>]*\bid="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!script) return null;
  try {
    return JSON.parse(script[1]!) as PageData;
  } catch {
    return null;
  }
}

export const tiktok: PostReader = {
  address(link) {
    const url = parseUrl(link);
    if (!url) return null;
    const post = /^\/(@[^/]*)\/(?:video|photo)\/(\d+)/.exec(url.pathname);
    // A photo post is a video to the page that holds its text.
    if (post) return `https://www.tiktok.com/${post[1]}/video/${post[2]}`;
    const short = /^(?:vm|vt)\.tiktok\.com$/.test(url.hostname) ? /^\/(\w+)/ : /^\/t\/(\w+)/;
    return short.test(url.pathname) ? `https://${url.hostname}${url.pathname}` : null;
  },

  async read(address, load) {
    let page = await load(address);
    const there = tiktok.address(page.url);
    // A short link to a photo post: its text is at the address of a video.
    if (there && /\/photo\//.test(page.url)) page = await load(there);
    const { pathname } = parseUrl(page.url) ?? { pathname: '/' };
    // A dead short link ends on the home page.
    if (page.status === 404 || pathname === '/') return 'gone';
    if (pathname.startsWith('/login')) return 'closed';
    const detail = pageData(page.text)?.__DEFAULT_SCOPE__?.['webapp.video-detail'];
    if (!detail) return 'closed';
    if (detail.statusCode) return 'gone';
    const item = detail.itemInfo?.itemStruct;
    if (item?.isContentClassified) return 'closed';
    const lines = (item?.contents ?? []).map((line) => line.desc ?? '').join('\n');
    const text = lines.trim() ? lines : (item?.desc ?? '');
    return text.trim() ? { title: '', text, ...(there ? { address: there } : {}) } : 'empty';
  },
};
