/**
 * Loads one page from the internet, straight from the phone.
 *
 * Every request says plainly who asks (the system names the app), sends no
 * cookies and keeps none. Redirects are followed here rather than by the
 * system, because short links pass through unencrypted addresses that iOS
 * refuses, and because the language of the request would get lost on the way.
 */

import { fetch } from 'expo/fetch';
import { decodeSingleByte, singleByte } from './charset';
import type { Page } from './post';

const PATIENCE = 20_000;
const MOST_HOPS = 10;
/** The largest recipe page of 212 had 6.5 MB. */
const MOST_BYTES = 16_000_000;
const READABLE = /^\s*(?:text\/|application\/(?:xhtml\+xml|xml|json|ld\+json))/i;
const CHARSET = /charset\s*=\s*["']?\s*([\w-]+)/i;

const secure = (address: string) => address.replace(/^http:/i, 'https:');

type Answer = Awaited<ReturnType<typeof fetch>>;

async function textOf(answer: Answer): Promise<string> {
  const type = answer.headers.get('content-type') ?? 'text/html';
  if (!READABLE.test(type) || Number(answer.headers.get('content-length') ?? 0) > MOST_BYTES) return '';
  const named = CHARSET.exec(type)?.[1];
  if (named && !singleByte(named)) return answer.text();
  // Old pages name their encoding only in the page itself, near the top.
  const bytes = new Uint8Array(await answer.arrayBuffer());
  const table = singleByte(named ?? CHARSET.exec(decodeSingleByte(bytes.subarray(0, 2048), 'western'))?.[1]);
  return table ? decodeSingleByte(bytes, table) : new TextDecoder().decode(bytes);
}

async function follow(
  address: string,
  language: string,
  isThere: ((url: string) => boolean) | undefined,
  signal: AbortSignal,
): Promise<Page> {
  let url = secure(address);
  for (let hop = 0; hop <= MOST_HOPS; hop++) {
    const ask = () =>
      fetch(url, { redirect: 'manual', credentials: 'omit', headers: { 'Accept-Language': language }, signal });
    // A connection the server closed in the meantime fails at once, and works the second time.
    const answer = await ask().catch((error: unknown) => {
      if (signal.aborted) throw error;
      return ask();
    });
    const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get('location') : null;
    if (!next) return { url: answer.url || url, status: answer.status, text: await textOf(answer) };
    url = secure(new URL(next, url).toString());
    if (isThere?.(url)) return { url, status: 200, text: '' };
  }
  // Sites that insist on cookies send the app in circles: a refusal, not a missing connection.
  return { url: secure(address), status: 403, text: '' };
}

/** The page at an address. Throws when the phone is offline, or when no answer came within 20 seconds. */
export async function loadPage(address: string, language: string, isThere?: (url: string) => boolean): Promise<Page> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A connection that breaks off while the page arrives is not always reported, so the clock decides.
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('No answer'));
      controller.abort();
    }, PATIENCE);
  });
  try {
    return await Promise.race([follow(address, language, isThere, controller.signal), tooLong]);
  } finally {
    clearTimeout(timer);
    // A film or an archive is not read, so the rest of it need not arrive.
    controller.abort();
  }
}
