/**
 * From whatever someone brings (a link, a copied text, a page shared from
 * Safari) to a recipe in the form. In this order, and no further than needed:
 *
 *   1. What came along is read on the phone. A whole recipe in it ends the
 *      search without a single request.
 *   2. A link is opened: a post by the reader for its service, any other page
 *      by the reader for web pages.
 *   3. A post that only links to its recipe: the likeliest of those links,
 *      three at most, and only if a whole recipe is there.
 *
 * Whatever was found comes back even when it is incomplete, together with the
 * reason, so that the form can say what is missing and where to get it.
 */

import { isExport } from '../logic/exported';
import { cleanText, importAllFromHtml } from '../logic/importRecipe';
import { draftFromText, isWhole, postName, type RecipeDraft } from '../logic/recipeDraft';
import { fromRecipeText } from '../logic/recipeText';
import { instagram } from './instagram';
import {
  isPin,
  linkIn,
  linksIn,
  parseUrl,
  platformOf,
  recipeLinks,
  tidyLink,
  withoutLinks,
  type Platform,
} from './links';
import { metaContent } from './meta';
import type { LoadPage, Page, Post, PostReader } from './post';
import { READS } from './switches';
import { tiktok } from './tiktok';
import { x } from './x';
import { titleOnly, youtube } from './youtube';

/** What arrives from the import field, the paste button or the share menu. */
export interface Brought {
  url?: string;
  text?: string;
  title?: string;
  /** The page as Safari had it open. */
  html?: string;
}

export type Problem =
  /** No connection, or nobody answered. */
  | 'offline'
  /** The service or the site does not let apps read this. */
  | 'closed'
  /** Deleted or private. */
  | 'gone'
  /** The link leads to a profile, a playlist, a picture: not to one post or page. */
  | 'unsupported'
  /** There are words, but no recipe in them. */
  | 'nothing'
  | 'noSteps'
  | 'noIngredients'
  /** Only the beginning of a long post. */
  | 'cut'
  /** YouTube shows a machine's translation, so measures may be off. */
  | 'translated'
  /** All recipes of a Tutam, which belong into the import field in Settings. */
  | 'export';

export interface Found {
  draft: RecipeDraft | null;
  /** All of them, when the page holds more than one: five lemonades, a cocktail and its variations. */
  choices?: RecipeDraft[];
  /** What the post or page is called: enough to keep it as a bookmark. */
  title: string;
  /** Where to open it again. */
  source: string | null;
  /** The post that led to `source`, when the recipe was on a page it links to. */
  via?: string;
  platform: Platform;
  /** The words of the post, to read along where something is missing. */
  text: string;
  /** What the cook should know, the most important first. Empty when all is well. */
  problems: Problem[];
}

const READERS: Partial<Record<Platform, PostReader>> = { youtube, instagram, tiktok, x };

/** What to say about the words of a post, and the recipe read from them. */
function problemsOf(draft: RecipeDraft | null, post: Pick<Post, 'cut' | 'translated'> = {}): Problem[] {
  const problems: Problem[] = [];
  if (post.cut) problems.push('cut');
  if (!draft) problems.push('nothing');
  else if (draft.ingredients.length < 2) problems.push('noIngredients');
  else if (draft.steps.length === 0) problems.push('noSteps');
  if (draft && post.translated) problems.push('translated');
  return problems;
}

/** What a web page holds: its recipe, or the first of several with the others to choose from. */
function inPage(html: string): Pick<Found, 'choices'> & { draft: RecipeDraft | null } {
  const drafts = importAllFromHtml(html);
  return { draft: drafts[0] ?? null, ...(drafts.length > 1 ? { choices: drafts } : {}) };
}

/** Another recipe of the same page. */
export function choose(found: Found, draft: RecipeDraft): Found {
  return { ...found, draft, title: draft.title, problems: problemsOf(draft) };
}

/** The first of these links that leads to a page with a whole recipe. */
async function behind(links: readonly string[], load: LoadPage): Promise<Omit<Found, 'platform' | 'text'> | null> {
  for (const link of links.slice(0, 3)) {
    try {
      const page = await load(link);
      const { draft, ...more } = platformOf(page.url) === 'web' ? inPage(page.text) : { draft: null };
      if (draft && isWhole(draft)) {
        return { ...more, draft, title: draft.title, source: tidyLink(page.url), problems: [] };
      }
    } catch {
      // One dead link says nothing about the next.
    }
  }
  return null;
}

/** A name for a post without a recipe: its title or its first line, not longer than a name should be. */
function nameOf(post: Post): string {
  const line = post.title || (post.text.split('\n').find((part) => /\p{L}{3}/u.test(part)) ?? '');
  const name = postName(withoutLinks(line)).replace(/[\s.,;:!…]+$/, '');
  return name.length <= 60 ? name : `${name.slice(0, 60).replace(/\s+\S*$/, '')}…`;
}

/** The recipe in the words of a post, or behind a link in them. */
async function fromPost(post: Post, source: string | null, platform: Platform, load: LoadPage): Promise<Found> {
  const own = draftFromText(post.text, post.title);
  const found = { title: own?.title || nameOf(post), source, platform, text: post.text };
  if (own && isWhole(own) && !post.cut) return { ...found, draft: own, problems: problemsOf(own, post) };

  const elsewhere = await behind(post.links ?? recipeLinks(post.text, post.title), load);
  if (!elsewhere) return { ...found, draft: own, problems: problemsOf(own, post) };
  return { ...found, ...elsewhere, ...(source ? { via: source } : {}) };
}

/** The name of a page, for keeping it without a recipe. */
const pageTitle = (page: Page) =>
  metaContent(page.text, 'og:title')?.trim() || cleanText(/<title[^>]*>([^<]*)<\/title>/i.exec(page.text)?.[1] ?? '');

/** A site that refuses apps, or sends a check for robots instead of its page. */
const isRefused = (status: number) =>
  status === 503 || (status >= 400 && status < 500 && status !== 404 && status !== 410);

/** Where a private blog or a members' area sends its visitors. */
const isSignIn = (address: string) => {
  const url = parseUrl(address);
  return (
    url !== null &&
    (/^accounts\./.test(url.hostname) ||
      /\/(?:log-?in|sign-?in|anmelden|uye-giris\w*|wp-login\.php)(?:\/|$)/i.test(url.pathname))
  );
};

async function fromLink(link: string, load: LoadPage, redirected = false): Promise<Found> {
  const platform = platformOf(link);
  const nothing = { draft: null, title: '', source: tidyLink(link), platform, text: '' };

  const reader = READERS[platform];
  if (reader) {
    const address = reader.address(link);
    if (!address) return { ...nothing, problems: ['unsupported'] };
    const post = READS[platform as keyof typeof READS]
      ? await reader.read(address, load)
      : platform === 'youtube'
        ? await titleOnly(address, load)
        : 'closed';
    if (typeof post === 'string')
      return { ...nothing, source: address, problems: [post === 'empty' ? 'nothing' : post] };
    if (post.closed) return { ...nothing, title: post.title, source: address, problems: ['closed'] };
    return fromPost(post, post.address ?? address, platform, load);
  }
  // The recipe behind a pin is a tap away in the browser, and can be shared from there.
  if (platform === 'closed' || isPin(link)) return { ...nothing, problems: ['closed'] };

  const page = await load(link);
  // A short link may have led to one of the services.
  if (platformOf(page.url) !== 'web' && !redirected) return fromLink(page.url, load, true);

  const source = tidyLink(page.url);
  const { draft, ...more } = inPage(page.text);
  if (draft) return { ...nothing, ...more, draft, title: draft.title, source, problems: problemsOf(draft) };
  if (isRefused(page.status) || isSignIn(page.url)) return { ...nothing, problems: ['closed'] };
  if (page.status === 404 || page.status === 410) return { ...nothing, problems: ['gone'] };
  if (page.status >= 500) return { ...nothing, problems: ['offline'] };
  // Where no recipe was found, the link the cook brought is the one to keep.
  if (!page.text) return { ...nothing, problems: ['unsupported'] };
  // Small services put the whole text of a post into the description for previews.
  const text = metaContent(page.text, 'og:description') ?? '';
  const described = draftFromText(text, pageTitle(page));
  return described
    ? { ...nothing, draft: described, title: described.title, source, text, problems: problemsOf(described) }
    : { ...nothing, title: pageTitle(page), problems: ['nothing'] };
}

/** Share menus send a link with a few words around it; a copied caption is longer than that. */
const FEW_WORDS = 200;

/** The plain address of a post on one of the services; null for any other link. */
const postAddress = (link: string): string | null => READERS[platformOf(link)]?.address(link) ?? null;

/** The link to open: the one that was handed over, or the one in a few words. */
const linkOf = ({ url, text = '' }: Brought): string | null =>
  url ?? (withoutLinks(text.trim()).length < FEW_WORDS ? linkIn(text) : null);

/** The address to keep with the recipe, known before anything is read. */
export function sourceOf(brought: Brought): string | null {
  const link = linkOf(brought);
  return link && (postAddress(link) ?? tidyLink(link));
}

/** Where a copied text comes from: the post whose link stands on a line of its own, above or below it. */
function origin(text: string): string | null {
  const lines = text.split('\n').map((line) => line.trim());
  const alone = [lines[0]!, lines.at(-1)!].find((line) => /^https?:\/\/\S+$/.test(line) && postAddress(line));
  return alone ? postAddress(alone) : null;
}

/** Never throws: what goes wrong comes back as a problem to show. */
export async function findRecipe(brought: Brought, load: LoadPage): Promise<Found> {
  try {
    return await find(brought, load);
  } catch {
    // Nothing is known to end here. Should some page manage it, its link is still worth keeping.
    const { title = '', text = '' } = brought;
    return { draft: null, title, source: sourceOf(brought), platform: 'web', text, problems: ['nothing'] };
  }
}

async function find(brought: Brought, load: LoadPage): Promise<Found> {
  const text = brought.text?.trim() ?? '';
  const title = brought.title?.trim() ?? '';
  const link = linkOf(brought);
  const platform = link ? platformOf(link) : 'web';
  const source = sourceOf(brought);
  const here = { title, source, platform, text: withoutLinks(text) && text };

  if (isExport(text)) return { ...here, draft: null, problems: ['export'] };
  // iOS counts a formatted document as text, and hands over its codes.
  if (text.startsWith('{\\rtf')) return { ...here, draft: null, problems: ['nothing'] };
  const sent = fromRecipeText(text);
  if (sent) {
    const { draft } = sent;
    const problems: Problem[] = draft.steps.length ? [] : ['noSteps'];
    return { ...here, draft, title: draft.title, source: sent.source ?? source, problems };
  }

  // 1. What came along: words that someone copied or marked themselves, or else the page they stand on.
  // A service's own page changes under the reader while it is open, so there only the link counts.
  const written = draftFromText(text, title);
  const html = platform === 'web' ? brought.html : undefined;
  const page = html && !(written && isWhole(written)) ? inPage(html) : { draft: null };
  const own = page.draft ?? written;
  if (own && isWhole(own)) {
    // A link inside a whole recipe leads to more of the same author's, not to where this one stood.
    return {
      ...here,
      ...page,
      draft: own,
      title: own.title,
      source: brought.url ? source : origin(text),
      problems: [],
    };
  }

  // 2. and 3. The link, or the links in a longer text.
  let found: Found;
  let isUnreachable = false;
  const ask: LoadPage = (...request) =>
    load(...request).catch((error: unknown) => {
      isUnreachable = true;
      throw error;
    });
  try {
    if (link) found = await fromLink(link, ask);
    else {
      found = await fromPost({ title, text }, null, platform, ask);
      // "You have to try this!" and a few more lines, around a link to a post.
      const post = own ? undefined : linksIn(text).find(({ url }) => postAddress(url));
      if (!found.draft && post) found = await fromLink(post.url, ask);
    }
  } catch {
    found = { ...here, draft: null, problems: [isUnreachable ? 'offline' : 'nothing'] };
  }
  // Part of a recipe that came along is better than nothing behind the link.
  if (!found.draft && own) return { ...here, ...page, draft: own, title: own.title, problems: problemsOf(own) };
  // Safari showed the page: that the site refuses the app is no news, and no reason to send anyone back to Safari.
  if (!found.draft && html) return { ...here, draft: null, problems: ['nothing'] };
  return { ...found, title: found.title || title, text: found.text || here.text };
}
