import { decodeEntities } from '../logic/page/html';

const META = /<meta\b((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTRIBUTE = /([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

/** The content of a page's `<meta property="og:title" content="…">`, line breaks kept; null when there is none. */
export function metaContent(html: string, name: string): string | null {
  for (const [, attributes = ''] of html.matchAll(META)) {
    const values: Record<string, string> = {};
    for (const [, key = '', double, single] of attributes.matchAll(ATTRIBUTE)) {
      values[key.toLowerCase()] = double ?? single ?? '';
    }
    if ((values.property ?? values.name)?.toLowerCase() === name && values.content !== undefined) {
      return decodeEntities(values.content);
    }
  }
  return null;
}
