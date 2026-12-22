/**
 * Reading a page's title and picture out of its HTML, for saved links.
 *
 * Pure text in, plain object out; whoever fetched the page decides how to do
 * that safely.
 */

import { TEXT_LIMITS, withinLimits } from './limits.js';

export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
}

/** The first web address in a text, if there is one. */
export function extractUrl(text: string): string | null {
  let url = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0] ?? null;
  // The sentence around it goes on after the address, but a bracket belongs to
  // the address if it was opened in there.
  while (url && (/[.,;:]$/.test(url) || closesNothing(url, '(', ')') || closesNothing(url, '[', ']'))) {
    url = url.slice(0, -1);
  }
  return url;
}

const closesNothing = (url: string, open: string, close: string): boolean =>
  url.endsWith(close) && url.split(close).length > url.split(open).length;

/**
 * The address somebody typed or pasted, if it is one. People type
 * "example.com/recipe", without what goes in front.
 */
export function addressIn(text: string): string | null {
  const typed = text.trim();
  return extractUrl(typed) ?? (/^[^\s:/@]+\.\p{L}[^\s.:/@]+([:/?#]\S*)?$/u.test(typed) ? `https://${typed}` : null);
}

/** The host a person would recognise, without the "www." in front. */
export function siteNameOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

function fromCodePoint(code: number): string {
  // A page can write any number it likes here, and one past the end of Unicode
  // makes `String.fromCodePoint` throw.
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '?';
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    '#39': "'",
    nbsp: ' ',
  };
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const key = entity.toLowerCase();
    if (named[key]) return named[key];
    if (key.startsWith('#x')) return fromCodePoint(parseInt(key.slice(2), 16));
    if (key.startsWith('#')) return fromCodePoint(parseInt(key.slice(1), 10));
    return match;
  });
}

/**
 * Pull the handful of tags a preview needs out of the HTML.
 *
 * A regex rather than a parser on purpose: this only ever looks at <meta> and
 * <title>, and pulling in a full DOM to read four attributes is not worth it.
 */
export function extractMetadata(html: string, url: string): LinkPreview {
  const head = html.slice(0, 200_000);
  const meta = new Map<string, string>();

  const tagRe = /<meta\s+([^>]+)>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(head)) !== null) {
    const attrs = m[1]!;
    const key =
      /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase() ?? null;
    const value = /content\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] ?? null;
    if (key && value && !meta.has(key)) meta.set(key, decodeEntities(value).trim());
  }

  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const pick = (...keys: string[]): string | null => {
    for (const k of keys) {
      const v = meta.get(k);
      if (v) return v;
    }
    return null;
  };

  // Pages can say what they like here, so only as much is taken as there is
  // room for.
  return withinLimits('links', {
    url,
    title: pick('og:title', 'twitter:title') ?? (titleTag ? decodeEntities(titleTag).trim() : null),
    description: pick('og:description', 'twitter:description', 'description'),
    imageUrl: pictureAt(pick('og:image', 'twitter:image', 'twitter:image:src'), url),
    siteName: pick('og:site_name') ?? siteNameOf(url),
  });
}

/** The address of a page's picture. Some pages put the whole picture there instead. */
function pictureAt(address: string | null, page: string): string | null {
  if (!address) return null;
  try {
    const { protocol, href } = new URL(address, page);
    return /^https?:$/.test(protocol) && href.length <= TEXT_LIMITS.links.imageUrl ? href : null;
  } catch {
    return null;
  }
}
