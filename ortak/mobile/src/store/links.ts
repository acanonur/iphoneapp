/**
 * Saving a link.
 *
 * It is kept at once, so that saving works with no reception, and gets its
 * title once this phone has had a look at the page. The phone looks for itself:
 * nobody else needs to know what somebody is reading.
 */

import { fetch } from 'expo/fetch';
import { extractMetadata, siteNameOf, type LinkPreview } from '../../../shared/src/linkMetadata.js';
import { newId } from '../util/id.js';
import { projects } from './useStore.js';

const TIMEOUT_MS = 8_000;
/** What describes a page is at the top of it, and some pages never end. */
const MAX_BYTES = 512 * 1024;

/** People type "example.com/recipe", without what goes in front. */
const address = (text: string): string => (/^[^\s:/]+\.\S+$/.test(text) ? `https://${text}` : text);

async function lookAt(url: string): Promise<LinkPreview | null> {
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: giveUp.signal,
      credentials: 'omit',
      headers: {
        accept: 'text/html,application/xhtml+xml',
        // Many sites have nothing to say to an app they do not know, and a
        // proper description for whatever makes previews.
        'user-agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)',
      },
    });
    const reader = response.body?.getReader();
    if (!reader || !response.ok || !response.headers.get('content-type')?.includes('html')) return null;

    const page = new Uint8Array(MAX_BYTES);
    let length = 0;
    while (length < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, MAX_BYTES - length);
      page.set(part, length);
      length += part.length;
    }
    return extractMetadata(new TextDecoder().decode(page.subarray(0, length)), response.url || url);
  } finally {
    // Also stops whatever is still on its way.
    giveUp.abort();
    clearTimeout(timer);
  }
}

/** Resolves when the title is there, or is not going to be. */
export async function saveLink(
  projectId: string,
  text: string,
  { title = null, note = null }: { title?: string | null; note?: string | null } = {},
): Promise<void> {
  const id = newId('link');
  const url = address(text.trim());
  projects.edit(projectId, 'links', [
    {
      id,
      url,
      title,
      description: null,
      imageUrl: null,
      siteName: siteNameOf(url),
      tags: [],
      note,
      archived: false,
    },
  ]);

  const seen = await lookAt(url).catch(() => null);
  // Removed again in the meantime, it has to stay that way.
  if (!seen || !projects.get(projectId)?.entities.links[id]) return;
  projects.edit(projectId, 'links', [
    {
      id,
      title: title ?? seen.title,
      description: seen.description,
      imageUrl: seen.imageUrl,
      siteName: seen.siteName ?? siteNameOf(url),
    },
  ]);
}
