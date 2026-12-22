/**
 * Links: finding them in what people paste, tidying them, and picking the one
 * under a video that leads to the written recipe. No network here.
 */

import { fold } from '../logic/search';

export type Platform = 'youtube' | 'instagram' | 'tiktok' | 'x' | 'closed' | 'web';

const HOSTS: readonly (readonly [Platform, RegExp])[] = [
  ['youtube', /(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|youtu\.be|y2u\.be)$/],
  ['instagram', /(?:^|\.)(?:instagram\.com|instagr\.am)$/],
  ['tiktok', /(?:^|\.)tiktok\.com$/],
  ['x', /(?:^|\.)(?:x\.com|twitter\.com)$/],
  // Hardly anything there can be read without an account, so the app does not even ask.
  [
    'closed',
    /(?:^|\.)(?:facebook\.com|fb\.com|fb\.watch|fb\.me|threads\.net|threads\.com|snapchat\.com|whatsapp\.com|linkedin\.com)$/,
  ],
];

/** An address as a URL object; null for anything that is not a web address. */
export function parseUrl(address: string): URL | null {
  try {
    const url = new URL(address);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url : null;
  } catch {
    return null;
  }
}

export function platformOf(address: string): Platform {
  const host = parseUrl(address)?.hostname.toLowerCase() ?? '';
  return HOSTS.find(([, pattern]) => pattern.test(host))?.[0] ?? 'web';
}

/** A picture that stands for a page elsewhere, on a site that does not want apps to look things up. */
export const isPin = (address: string): boolean =>
  /(?:^|\.)(?:pinterest\.[a-z.]+|pin\.it)$/i.test(parseUrl(address)?.hostname ?? '');

/** Parameters that only say who shared a link, and where. */
const TRACKING = /^(?:utm_\w+|fbclid|gclid|igsh|igshid|si|mc_[ce]id|srsltid|ref_src|_branch_match_id)$/i;

/** The address to open and to keep: encrypted, and without tracking parameters. */
export function tidyLink(address: string): string {
  const url = parseUrl(address);
  if (!url) return address;
  // iOS opens no unencrypted page, and every recipe site answers on https by now.
  url.protocol = 'https:';
  const kept = url.search
    .slice(1)
    .split('&')
    .filter((pair) => pair && !TRACKING.test(pair.split('=')[0]!));
  url.search = kept.length > 0 ? `?${kept.join('&')}` : '';
  // "#comments" or a text fragment is a place on the page. "#/recipe/12" is a page of its own.
  if (!/^#[!/]/.test(url.hash)) url.hash = '';
  return url.toString();
}

/** Whether two addresses lead to the same page: with or without "www.", a slash at the end, tracking. */
export function isSameLink(a: string, b: string): boolean {
  const key = (address: string) =>
    tidyLink(address)
      .replace(/^https:\/\/(?:www\.|m\.)?/i, '')
      .replace(/\/$/, '');
  return parseUrl(a) !== null && parseUrl(b) !== null && key(a) === key(b);
}

/** "instagram.com" for a link; null for a name, a book, an empty line. */
export function siteOf(source: string | undefined): string | null {
  return (source && parseUrl(source)?.hostname.replace(/^(?:www|m)\./, '')) || null;
}

export interface Link {
  url: string;
  /** The words in front of the link, or on the line above it: "Recipe:", "Zum Rezept". */
  label: string;
}

/** With "https://" or "www.", or one of the four services without either, as address bars show them. */
const LINK =
  /(?:https?:\/\/|www\.)[^\s<>"]+|(?<![\w@./-])(?:(?:m|vm|vt|music|mobile)\.)?(?:youtube\.com|youtu\.be|instagram\.com|tiktok\.com|x\.com|twitter\.com)\/[^\s<>"]+/gi;
const TRAILING = /[).,;:!?\]}'"»”’*…]+$/;

/** Cuts off what belongs to the sentence. A bracket opened inside the address stays: "/wiki/Mule_(cocktail)". */
export function withoutTrailing(address: string): string {
  const cut = address.replace(TRAILING, '');
  const isOpen = cut.split('(').length > cut.split(')').length;
  return isOpen && address[cut.length] === ')' ? `${cut})` : cut;
}

export function linksIn(text: string): Link[] {
  const found: Link[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, n) => {
    let from = 0;
    for (const match of line.matchAll(LINK)) {
      const raw = withoutTrailing(match[0]);
      let label = line.slice(from, match.index);
      from = match.index + match[0].length;
      // Nothing in front of it: the line above usually says what the link is.
      if (!/\p{L}{2}/u.test(label)) {
        for (let k = n - 1, blanks = 0; k >= 0 && blanks <= 1; k--) {
          const above = lines[k]!;
          if (!above.trim()) blanks++;
          else {
            if (!/https?:\/\/|www\./i.test(above) && /\p{L}{2}/u.test(above)) label = above;
            break;
          }
        }
      }
      const url = /^https?:/i.test(raw) ? raw : `https://${raw}`;
      if (parseUrl(url)) found.push({ url, label: label.trim().slice(-120) });
    }
  });
  return found;
}

/** What someone typed or pasted into the import field: the address in it, if there is one. */
export function linkIn(text: string): string | null {
  const first = linksIn(text)[0];
  if (first) return first.url;
  // "example.com/soup", typed without anything around it.
  const typed = text.trim();
  const bare = /^[\w-]+(?:\.[\w-]+)+(?:[/?#]\S*)?$/.test(typed) && !/^\d+(?:\.\d+)*$/.test(typed);
  return bare && parseUrl(`https://${typed}`) ? `https://${typed}` : null;
}

/** The text without its links: what is left is what the person wrote. */
export function withoutLinks(text: string): string {
  return text.replace(LINK, ' ').trim();
}

// ------------------------------------------------- which link has the recipe --

/** Never a recipe page: other services, shops, music, tip jars. */
const ELSEWHERE =
  /(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com|instagram\.com|instagr\.am|facebook\.(?:com|de)|fb\.(?:com|me|watch)|twitter\.com|x\.com|t\.co|tiktok\.com|pinterest\.[a-z.]+|pin\.it|threads\.(?:net|com)|snapchat\.com|twitch\.tv|discord\.(?:gg|com)|t\.me|wa\.me|whatsapp\.com|linkedin\.com|patreon\.com|ko-fi\.com|buymeacoffee\.com|paypal\.(?:me|com)|amazon\.[a-z.]+|amzn\.(?:to|eu)|a\.co|etsy\.(?:com|me)|ebay\.[a-z.]+|spotify\.com|apple\.com|play\.google\.com|soundcloud\.com|epidemicsound\.com|artlist\.io|bensound\.com|incompetech\.com|creativecommons\.org|payhip\.com|gumroad\.com|linktr\.ee|beacons\.ai)$/;
const SAYS_RECIPE =
  /\b(?:recipes?|rezept\w*|tarif\w*|printable|print|written|ingredients?|zutaten|zubereitung|anleitung|nachlesen|malzeme\w*|yapilis\w*|hazirlanis\w*)\b/;
const SAYS_OTHERWISE =
  /\b(?:shop|store|merch\w*|products?|produkt\w*|collections?|cookbooks?|e?books?|buch|buecher|bucher|kochbuch\w*|backbuch\w*|kitap\w*|newsletter|subscribe|abonn\w*|abone|join|membership|course|kurs\w*|courses|app|apps|discount|coupon|code|gear|equipment|kategori\w*|category|categories|tags?|camera|kamera|music|musik|muzik|sponsor\w*|werbung|partner\w*|kooperation\w*|impressum|datenschutz|privacy|kontakt|contact|podcast|patreon|wunschzettel|wishlist|canli|yayin|unterstutz\w*|support|donat\w*)\b/;
const SAYS_MORE = /\b(?:more|other|also|related|weitere\w*|mehr|andere|diger|daha|tum|alle|all|begenilen|playlist)\b/;
/** The address of a list, not of a recipe: "/recipes", "/de/rezepte". */
const LIST = /^(?:(?:recipes?|rezepte?|tarif(?:ler)?|blog|home|index|start|html|php|en|de|tr) ?)*$/;
/** Words of a title that name no dish. */
const COMMON =
  /^(?:recipe|recipes|rezept|rezepte|tarif|tarifi|tarifleri|http|https|html|blog|with|easy|quick|best|shorts|einfach|schnell|kolay|pratik|yemek)$/;

const plain = (text: string) =>
  fold(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** German titles write "ä" where addresses write "ae". */
const flat = (word: string) => word.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u');

/** Whether the address itself says that it is a recipe: "/banana-bread-recipe", "/rezepte/kaesekuchen". */
function saysRecipe(link: Link): boolean {
  return SAYS_RECIPE.test(plain(pathOf(link)));
}

function pathOf({ url }: Link): string {
  const path = parseUrl(url)?.pathname ?? '';
  try {
    return decodeURIComponent(path);
  } catch {
    // A broken escape: the raw path will do.
    return path;
  }
}

/** `isOnly`: no other link in the post says that it is a recipe. */
function likelihood(link: Link, title: string, isOnly: boolean): number {
  const url = parseUrl(link.url);
  if (!url || ELSEWHERE.test(url.hostname.toLowerCase())) return -99;
  const label = plain(link.label);
  const slug = plain(pathOf(link));
  // A bare home page is never the recipe.
  let score = LIST.test(slug) ? -5 : 0;
  if (SAYS_RECIPE.test(label)) score += 4;
  const parts = slug.split(' ').filter((word) => word.length >= 4);
  const alike = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);
  const dish = [...new Set(plain(title).split(' '))].filter((word) => word.length >= 4 && !COMMON.test(word));
  const shared = dish.filter((word) => parts.some((part) => alike(part, word) || alike(flat(part), word)));
  // Several such addresses that nothing ties to this post are a list of the cook's other recipes.
  if (saysRecipe(link) && (isOnly || shared.length > 0 || SAYS_RECIPE.test(label))) score += 3;
  // One long word names a dish as well as two short ones: "kaesespaetzle".
  score += Math.min(
    4,
    shared.reduce((sum, word) => sum + (word.length >= 8 ? 3 : 2), 0),
  );
  if (SAYS_OTHERWISE.test(label) || SAYS_OTHERWISE.test(slug) || /(?:^|[.-])(?:shop|store)\./.test(url.hostname)) {
    score -= 6;
  }
  if (SAYS_MORE.test(label)) score -= 3;
  return score;
}

/**
 * The links in a post that may lead to its written recipe, likeliest first.
 * Only a guess: the caller opens at most a few and keeps the first page that
 * really holds a recipe.
 */
export function recipeLinks(text: string, title: string): string[] {
  const seen = new Set<string>();
  const links = linksIn(text);
  const isOnly = links.filter(saysRecipe).length === 1;
  return links
    .map((link, index) => ({ url: tidyLink(link.url), score: likelihood(link, title, isOnly), index }))
    .filter(({ url, score }) => score >= 3 && !seen.has(url) && seen.add(url))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ url }) => url);
}
