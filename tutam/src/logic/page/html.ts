/**
 * A small, forgiving HTML reader: just enough structure to find a recipe on a
 * page. No dependency, no DOM — the app runs on Hermes, which has neither.
 *
 * parseHtml builds a tree; textLines turns (part of) it into the lines a
 * person sees, each with what a reader needs to know about it: is it a
 * heading, a list item, bold.
 */

export interface El {
  tag: string;
  /** The raw attribute text; read with attr(). Parsed on demand, most tags are never asked. */
  raw: string;
  children: (El | string)[];
  parent: El | null;
  /** How many elements it stands in. */
  depth: number;
}

/** Real pages nest some 45 deep. Browsers stop at 512, and so does this, or a broken page would use up the stack. */
const DEEPEST = 512;

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
/** Elements whose content is not page text; skipped as a whole. */
const SKIPPED = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'iframe',
  'textarea',
  'select',
  'object',
  'video',
  'audio',
  'canvas',
  'math',
]);
/** Elements that start a new line. */
const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'body',
  'button',
  'caption',
  'center',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'label',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
]);
/** Opening one of these closes an open <p>. */
const CLOSES_P = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
]);
/** Opening the key closes an open element of the listed kinds, looking no further up than the listed fences. */
const CLOSES: Readonly<Record<string, readonly [readonly string[], readonly string[]]>> = {
  li: [['li'], ['ul', 'ol']],
  dt: [['dt', 'dd'], ['dl']],
  dd: [['dt', 'dd'], ['dl']],
  tr: [['tr'], ['table']],
  td: [
    ['td', 'th'],
    ['tr', 'table'],
  ],
  th: [
    ['td', 'th'],
    ['tr', 'table'],
  ],
  option: [['option'], ['select']],
};

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  shy: '',
  zwnj: '',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  sbquo: '‚',
  laquo: '«',
  raquo: '»',
  deg: '°',
  // Meant as a degree sign: "180 &ordm;C".
  ordm: '°',
  times: '×',
  plus: '+',
  minus: '−',
  plusmn: '±',
  prime: '′',
  rarr: '→',
  frac12: '½',
  half: '½',
  frac14: '¼',
  frac34: '¾',
  frac13: '⅓',
  frac23: '⅔',
  frac15: '⅕',
  frac18: '⅛',
  frac38: '⅜',
  frac58: '⅝',
  frac78: '⅞',
  frasl: '⁄',
  euro: '€',
  copy: '©',
  reg: '®',
  trade: '™',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  szlig: 'ß',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  ccedil: 'ç',
  icirc: 'î',
  iuml: 'ï',
  ocirc: 'ô',
  ucirc: 'û',
  ntilde: 'ñ',
  oacute: 'ó',
  iacute: 'í',
  uacute: 'ú',
  igrave: 'ì',
  ograve: 'ò',
  ugrave: 'ù',
  atilde: 'ã',
  otilde: 'õ',
  aring: 'å',
  oslash: 'ø',
  aelig: 'æ',
  oelig: 'œ',
  scedil: 'ş',
  gbreve: 'ğ',
  inodot: 'ı',
  imath: 'ı',
};
const NAMED_UPPER: Readonly<Record<string, string>> = {
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  Eacute: 'É',
  Ccedil: 'Ç',
  Scedil: 'Ş',
  Gbreve: 'Ğ',
  Idot: 'İ',
  Prime: '″',
};

/** Character references as characters, in one pass so "&amp;lt;" becomes "&lt;" and not "<". */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (entity, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return NAMED_UPPER[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? entity;
  });
}

/**
 * Quotes count only behind "=", as in a browser: `<li class="a"">` is closed all the same. Without "<" among the
 * attributes, a page full of unclosed tags is read in one go. Of a comment only the start: its end is looked up with
 * indexOf, for the phone's engine searches a pattern like "<!--[\s\S]*?-->" to the end of the page at every comment.
 */
const TAG = /<(\/?)([a-z][a-z0-9:-]*)((?:=\s*(?:"[^"]*"|'[^']*')|=(?!\s*["'])|[^<>=])*)>|<!--|<![^>]*>|<\?[^>]*>/gi;

/** The page as a tree under a made-up root element. Never throws: anything can come from the web. */
export function parseHtml(html: string): El {
  const root: El = { tag: '#root', raw: '', children: [], parent: null, depth: 0 };
  let open = root;
  let at = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    if (m.index > at) open.children.push(html.slice(at, m.index));
    at = TAG.lastIndex;
    if (m[0] === '<!--') {
      // "<!-->" is a whole comment, and one may lack its end.
      const end = html.indexOf('-->', m.index + 2);
      at = TAG.lastIndex = end < 0 ? html.length : end + 3;
      continue;
    }
    if (m[2] === undefined) continue; // a doctype or processing instruction
    const tag = m[2].toLowerCase();

    // "</br>" breaks the line like "<br>".
    if (m[1] === '/' && tag !== 'br') {
      // Close up to the matching open tag; a stray closing tag is ignored.
      let up: El | null = open;
      while (up && up.tag !== tag) up = up.parent;
      if (up && up.parent) open = up.parent;
      continue;
    }

    const raw = m[3] ?? '';
    if (SKIPPED.has(tag)) {
      if (raw.endsWith('/')) continue;
      const end = new RegExp(`</${tag}\\s*>`, 'gi');
      end.lastIndex = at;
      const closed = end.exec(html);
      if (closed) {
        at = end.lastIndex;
        TAG.lastIndex = at;
      } else if (tag === 'script' || tag === 'style') {
        at = html.length;
        break;
      }
      continue;
    }

    if (open.tag === 'p' && CLOSES_P.has(tag) && open.parent) open = open.parent;
    const rule = CLOSES[tag];
    if (rule) {
      for (let up: El | null = open; up && up.parent && !rule[1].includes(up.tag); up = up.parent) {
        if (rule[0].includes(up.tag)) {
          open = up.parent;
          break;
        }
      }
    }

    const el: El = { tag, raw, children: [], parent: open, depth: open.depth + 1 };
    open.children.push(el);
    // "<div/>" is an open tag in HTML; only void elements may close themselves.
    const holds = !VOID.has(tag) && (!raw.endsWith('/') || BLOCK.has(tag));
    if (holds && el.depth < DEEPEST) open = el;
  }
  if (at < html.length) open.children.push(html.slice(at));
  return root;
}

const ATTRIBUTE = new Map<string, RegExp>();

/** An attribute's decoded value, "" for one without a value, null when absent. */
export function attr(el: El, name: string): string | null {
  if (!el.raw) return null;
  let pattern = ATTRIBUTE.get(name);
  if (!pattern) {
    pattern = new RegExp(`(?:^|[\\s"'/])${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))|(?=[\\s/>]|$))`, 'i');
    ATTRIBUTE.set(name, pattern);
  }
  const m = pattern.exec(el.raw);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

/** Calls visit for every element, parents first; return false to stay out of an element. */
export function walk(el: El, visit: (el: El) => boolean | void): void {
  for (const child of el.children) {
    if (typeof child === 'string') continue;
    if (visit(child) !== false) walk(child, visit);
  }
}

export interface Line {
  text: string;
  /** The element the line belongs to: "h2", "li", "p", "tr", "div" … */
  tag: string;
  /** All of the text is bold. */
  bold: boolean;
  /** The block element itself, for questions about where the line sits. */
  el: El;
}

const isBold = (tag: string) => tag === 'b' || tag === 'strong';

function firstText(el: El): string {
  for (const child of el.children) {
    const text = typeof child === 'string' ? child : firstText(child);
    if (text.trim()) return text;
  }
  return '';
}

/** A table row whose cells are plain text reads as one line ("500 g" + "Mehl"). */
function isPlainRow(row: El): boolean {
  let cells = 0;
  let amounts = 0;
  let plain = true;
  walk(row, (el) => {
    if (el.tag === 'td' || el.tag === 'th') {
      cells++;
      // Two ingredients side by side stay two lines.
      if (/^\s*[\d½⅓⅔¼¾]/.test(firstText(el))) amounts++;
    } else if (el.tag === 'li' || el.tag === 'table' || el.tag === 'br' || /^h[1-6]$/.test(el.tag)) plain = false;
    return plain;
  });
  return plain && cells > 1 && amounts <= 1;
}

/** How a line begins that is no item and no step of its own: "… bake at / 350 degrees". */
const GOES_ON = /^[ \t]*(?:[^\s\d•*–-]|\d{3} ?(?:°|degrees?\b|grad\b|derece))/i;

/** The lines of a typed text. One broken at a fixed width goes on in the next, as in old recipe collections. */
function typedLines(text: string): string[] {
  const typed = text.split(/\r?\n/);
  // Nobody broke this one: every line is a line.
  if (typed.some((line) => line.length > 100)) return typed;
  const lines: string[] = [];
  let isFull = false;
  for (const line of typed) {
    if (isFull && GOES_ON.test(line)) lines.push(`${lines.pop()!} ${line.trim()}`);
    else lines.push(line);
    isFull = line.length >= 58;
  }
  return lines;
}

/**
 * The text of an element as lines, the way it breaks on the page. `joins` may
 * keep more rows of a table in one line than those that hold one amount.
 */
export function textLines(root: El, options?: { skip?: (el: El) => boolean; joins?: (row: El) => boolean }): Line[] {
  const lines: Line[] = [];
  let text = '';
  let boldLength = 0;
  let bold = 0;
  /** Inside <pre> a line break in the source is one on the page. */
  let typed = 0;

  const flush = (el: El) => {
    const clean = decodeEntities(text)
      // Soft hyphens inside the words: "Zu\u00adta\u00adten".
      .replace(/[\u00ad\ufffc]/g, '')
      .replace(/[\s\u00a0\u200b\u200e\u200f\ufeff]+/g, ' ')
      .trim();
    if (clean) {
      const letters = text.replace(/[\s:.;-]+/g, '').length;
      lines.push({ text: clean, tag: el.tag, bold: letters > 0 && boldLength >= letters, el });
    }
    text = '';
    boldLength = 0;
  };

  const visit = (el: El, line: El, inRow: boolean) => {
    for (const child of el.children) {
      if (typeof child === 'string') {
        const parts = typed > 0 && !inRow ? typedLines(child) : [child];
        parts.forEach((part, i) => {
          if (i > 0) flush(line);
          // "Ince Un<em>Çok Amaçlı": two words that only their style keeps apart.
          text += /[\p{Ll})]$/u.test(text.slice(-2)) && /^\p{Lu}/u.test(part) ? ` ${part}` : part;
          if (bold > 0) boldLength += part.replace(/[\s:.;-]+/g, '').length;
        });
        continue;
      }
      const { tag } = child;
      if (tag === 'br') {
        flush(line);
      } else if (tag === 'title' || options?.skip?.(child)) {
        continue;
      } else if (inRow) {
        text += ' ';
        visit(child, line, true);
        text += ' ';
      } else if (tag === 'tr' && (isPlainRow(child) || options?.joins?.(child))) {
        flush(line);
        visit(child, child, true);
        flush(child);
      } else if (BLOCK.has(tag)) {
        flush(line);
        if (tag === 'pre') typed++;
        visit(child, child, false);
        flush(child);
        if (tag === 'pre') typed--;
      } else if (isBold(tag)) {
        bold++;
        visit(child, line, false);
        bold--;
      } else {
        visit(child, line, false);
      }
    }
  };
  visit(root, root, false);
  flush(root);
  return lines;
}
