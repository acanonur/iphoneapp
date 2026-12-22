/**
 * YouTube: the title and the full description of a video, from its public page.
 *
 * The page carries its data as JSON in a script. There is no documented
 * format, so this looks in three places and is content with any of them. When
 * YouTube shows a consent or "not a robot" page instead, its oEmbed service
 * still gives the title, and the rest is left to the cook.
 */

import { isTurkish } from '../logic/recipeDraft';
import { parseUrl, platformOf } from './links';
import type { LoadPage, Page, Post, PostReader, Refusal } from './post';

const ID = /^[\w-]{11}$/;

/** The 11 characters that name a video, from any of the shapes its links come in. */
export function youtubeId(link: string, depth = 0): string | null {
  const url = parseUrl(link);
  if (!url || platformOf(link) !== 'youtube' || depth > 2) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const valid = (id: string | null | undefined) => (id && ID.test(id) ? id : null);
  if (/(?:^|\.)(?:youtu\.be|y2u\.be)$/.test(url.hostname)) return valid(parts[0]);
  // Consent pages and attribution links carry the real address in a parameter.
  const inner =
    url.searchParams.get('continue') ?? (parts[0] === 'attribution_link' ? url.searchParams.get('u') : null);
  if (inner) return youtubeId(inner.startsWith('/') ? `https://www.youtube.com${inner}` : inner, depth + 1);
  if (/^(?:shorts|live|embed|v|e|w|video|watch)$/.test(parts[0] ?? '') && valid(parts[1])) return parts[1]!;
  return valid(url.searchParams.get('v'));
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null;

/** The end of a JSON object that starts at `from`. */
function objectEnd(html: string, from: number): number {
  let depth = 0;
  let inString = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return html.length;
}

/** `var name = {…}` (computers) or `var name = '\x7b…'` (phones) in a script of the page, as an object. */
function pageData(html: string, name: string): unknown {
  for (let at = html.indexOf(name); at >= 0; at = html.indexOf(name, at + 1)) {
    const start = /^["'\]\s]*=\s*/.exec(html.slice(at + name.length, at + name.length + 40));
    if (!start) continue;
    const from = at + name.length + start[0].length;
    const quote = html[from];
    let json: string;
    if (quote === '{') json = html.slice(from, objectEnd(html, from));
    else if (quote === "'" || quote === '"') {
      let end = from + 1;
      while (end < html.length && html[end] !== quote) end += html[end] === '\\' ? 2 : 1;
      json = html
        .slice(from + 1, end)
        .replace(/\\x([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/\\\\/g, '\\');
    } else continue;
    try {
      return JSON.parse(json);
    } catch {
      // The name is mentioned more than once; the next place may hold the data.
    }
  }
  return undefined;
}

/** Every value stored under a key, however deep. */
function valuesOf(node: unknown, key: string, found: unknown[] = []): unknown[] {
  if (Array.isArray(node)) for (const item of node) valuesOf(item, key, found);
  else if (isObject(node)) {
    for (const [name, value] of Object.entries(node)) {
      if (name === key) found.push(value);
      valuesOf(value, key, found);
    }
  }
  return found;
}

/** YouTube writes a text as a string, as { simpleText }, as { content } or as { runs: [{ text }] }. */
function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!isObject(value)) return '';
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (typeof value.content === 'string') return value.content;
  if (Array.isArray(value.runs)) return value.runs.map((run) => (isObject(run) ? String(run.text ?? '') : '')).join('');
  return '';
}

/** The visible text shortens its links ("www.example.com/rec…"); the whole address is in the command behind each. */
function withWholeLinks(body: unknown): string {
  if (!isObject(body)) return '';
  const shown = textOf(body);
  const runs = (Array.isArray(body.commandRuns) ? body.commandRuns : [])
    .filter(isObject)
    .map((run) => ({ from: Number(run.startIndex ?? 0), length: Number(run.length ?? 0), run }))
    .sort((a, b) => a.from - b.from);
  let text = '';
  let at = 0;
  for (const { from, length, run } of runs) {
    if (!length || from < at) continue;
    const words = shown.slice(from, from + length);
    let address = valuesOf(run, 'url').find((url): url is string => typeof url === 'string') ?? '';
    const redirect = parseUrl(address);
    if (redirect?.pathname === '/redirect') address = redirect.searchParams.get('q') ?? address;
    // Hashtags, times ("2:15") and names ("/ @channel") are links as well, and better left as words.
    const isLink = /^https?:/.test(address) && /^\s*(?:https?:|www\.)|\.[a-z]{2}|(?:\.\.\.|…)\s*$/i.test(words);
    text += shown.slice(at, from) + (isLink ? address : words);
    at = from + length;
  }
  return text + shown.slice(at);
}

/** Title and description out of a watch page; null when the page holds neither. */
export function readWatchPage(html: string): (Post & { original: boolean }) | null {
  const player = pageData(html, 'ytInitialPlayerResponse');
  const details = isObject(player) && isObject(player.videoDetails) ? player.videoDetails : null;
  if (details && typeof details.shortDescription === 'string') {
    return { title: textOf(details.title), text: details.shortDescription, original: true };
  }
  // Without the player, the words are still in the data of the page around it: the copy made for display.
  const data = pageData(html, 'ytInitialData');
  if (!data) return null;
  const titles = ['videoDescriptionHeaderRenderer', 'videoMetadataViewModel', 'playerOverlayVideoDetailsRenderer'];
  const title = titles
    .flatMap((key) => valuesOf(data, key))
    .map((node) => (isObject(node) ? textOf(node.title) : ''))
    .find(Boolean);
  const bodies = [...valuesOf(data, 'attributedDescriptionBodyText'), ...valuesOf(data, 'attributedDescription')];
  let text = bodies.map(withWholeLinks).find(Boolean) ?? '';
  if (!text) {
    // A second layout keeps the description in pieces.
    for (const list of valuesOf(data, 'richTextListViewModel')) {
      const segments = isObject(list) && Array.isArray(list.segments) ? list.segments : [];
      text = segments.map((segment) => (isObject(segment) ? withWholeLinks(segment.sectionString) : '')).join('');
      if (text) break;
    }
  }
  return title || text ? { title: title ?? '', text, original: false } : null;
}

/** The title as its author wrote it, from the service YouTube offers for showing a video elsewhere. */
export async function titleOnly(address: string, load: LoadPage): Promise<Post | Refusal> {
  const page = await load(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(address)}`);
  if (page.status === 400 || page.status === 403 || page.status === 404) return 'gone';
  try {
    const { title } = JSON.parse(page.text) as { title?: unknown };
    return typeof title === 'string' && title ? { title, text: '', closed: true } : 'closed';
  } catch {
    // "Unauthorized": a video its owner does not want on other pages.
    return 'closed';
  }
}

/** A consent page, a check for robots, or a refusal: not the video. */
const isWall = (page: Page) =>
  page.status === 429 ||
  page.status === 403 ||
  /^https:\/\/(?:consent\.youtube\.com|(?:www\.)?google\.[a-z.]+\/sorry)/.test(page.url);

/** Which of the app's languages a title is in, as far as its spelling gives it away. */
const languageOf = (title: string) =>
  isTurkish(title)
    ? 'tr'
    : /[äöüß]|\b(?:rezepte?|und|mit|ohne|selber|einfach\w*|schnell\w*|backen|kochen)\b/i.test(title)
      ? 'de'
      : 'en';

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

export const youtube: PostReader = {
  address(link) {
    const id = youtubeId(link);
    if (!id) return null;
    return /\/shorts\//.test(link) ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
  },

  async read(address, load) {
    // Always the ordinary address: the page of a Short can lack the description, and in the EU it asks for consent first.
    const watch = async (language?: string) => {
      const page = await load(`https://m.youtube.com/watch?v=${youtubeId(address)}`, language);
      return isWall(page) ? null : readWatchPage(page.text);
    };
    const shown = await watch();
    if (shown?.text && shown.original) return { title: shown.title, text: shown.text };

    // The copy for display may be a machine's translation, and nothing on the page says so. That is more than a
    // matter of taste: a "su bardağı" of 200 ml arrives as an American cup. The author's own title gives it away.
    const real = await titleOnly(address, load);
    if (!shown?.text) return shown && typeof real !== 'string' ? { title: real.title, text: '' } : real;
    if (typeof real === 'string' || same(real.title, shown.title)) return { title: shown.title, text: shown.text };
    const again = await watch(languageOf(real.title));
    const isAuthors = again?.text && (again.original || same(real.title, again.title));
    return isAuthors
      ? { title: real.title, text: again.text }
      : { title: real.title, text: shown.text, translated: true };
  },
};
