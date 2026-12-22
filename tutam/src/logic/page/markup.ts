/**
 * Recipe data written into the page's own tags — schema.org microdata
 * (itemprop), its RDFa twin (property) and the h-recipe microformat — turned
 * into the same shape as a JSON-LD node, so one importer reads them all.
 */

import { attr, textLines, walk, type El } from './html';

type Json = Record<string, unknown>;

/** How one markup language says "this is a thing" and "this is its property". */
interface Vocabulary {
  /** The type an element introduces, or null when it introduces none. */
  type(el: El): string | null;
  /** The property names an element carries. */
  props(el: El): readonly string[];
}

const words = (value: string | null) => (value ? value.split(/\s+/).filter(Boolean) : []);
const localName = (name: string) => name.replace(/^.*[/#:]/, '');

const MICRODATA: Vocabulary = {
  type: (el) =>
    el.raw.includes('item') && attr(el, 'itemscope') !== null ? localName(attr(el, 'itemtype')?.trim() ?? '') : null,
  props: (el) => (el.raw.includes('itemprop') ? words(attr(el, 'itemprop')).map(localName) : []),
};

const RDFA: Vocabulary = {
  type: (el) => (el.raw.includes('typeof') ? words(attr(el, 'typeof')).map(localName).join(' ') : null),
  props: (el) => (el.raw.includes('property') ? words(attr(el, 'property')).map(localName) : []),
};

/** Microformat class names, old and new, as schema.org property names. */
const H_RECIPE: Readonly<Record<string, string>> = {
  'p-name': 'name',
  fn: 'name',
  'p-ingredient': 'recipeIngredient',
  ingredient: 'recipeIngredient',
  'e-instructions': 'recipeInstructions',
  instructions: 'recipeInstructions',
  'p-yield': 'recipeYield',
  yield: 'recipeYield',
  'dt-duration': 'totalTime',
  duration: 'totalTime',
  'p-summary': 'description',
  summary: 'description',
};
const MICROFORMAT: Vocabulary = {
  type: (el) => (words(attr(el, 'class')).some((c) => c === 'h-recipe' || c === 'hrecipe') ? 'Recipe' : null),
  props: (el) =>
    el.raw.includes('class') ? [...new Set(words(attr(el, 'class')).flatMap((c) => H_RECIPE[c] ?? []))] : [],
};

const INSTRUCTIONS = new Set(['recipeInstructions', 'instructions']);
const INGREDIENTS = new Set(['recipeIngredient', 'ingredients']);

function valueOf(el: El, prop: string): unknown {
  const content = attr(el, 'content');
  if (content !== null && (el.tag === 'meta' || content.trim())) return content;
  if (el.tag === 'time') {
    const when = attr(el, 'datetime');
    if (when) return when;
  }
  if (el.tag === 'link' || el.tag === 'img') return attr(el, 'href') ?? attr(el, 'src') ?? '';
  const lines = textLines(el).map((line) => line.text);
  // Instructions and an ingredient list wrapped as one property keep their lines.
  if (INSTRUCTIONS.has(prop)) return lines;
  if (INGREDIENTS.has(prop) && (el.tag === 'ul' || el.tag === 'ol' || el.tag === 'div')) return lines;
  return lines.join(' ');
}

/** One item with its properties; items inside it that are not its properties are left alone. */
function readItem(root: El, type: string, vocabulary: Vocabulary, byId: (id: string) => El | null): Json {
  const node: Json = { '@type': type };
  const add = (prop: string, value: unknown) => {
    const known = node[prop];
    const list = Array.isArray(value) ? value : [value];
    node[prop] = known === undefined ? value : [...(Array.isArray(known) ? known : [known]), ...list];
  };
  const visit = (el: El): boolean => {
    const props = vocabulary.props(el);
    const inner = vocabulary.type(el);
    if (inner !== null) {
      if (props.length > 0) {
        const item = readItem(el, inner, vocabulary, byId);
        // A step that is a thing without a text of its own: its words are the step.
        const lines = textLines(el).map((line) => line.text);
        for (const prop of props)
          add(
            prop,
            INSTRUCTIONS.has(prop) && item.text === undefined && item.itemListElement === undefined ? lines : item,
          );
      }
      return false;
    }
    for (const prop of props) add(prop, valueOf(el, prop));
    // A property's own text may hold further properties, except where its lines were taken whole.
    return !props.some((prop) => INSTRUCTIONS.has(prop) || INGREDIENTS.has(prop));
  };
  walk(root, visit);
  for (const id of words(attr(root, 'itemref'))) {
    const other = byId(id);
    if (other && visit(other)) walk(other, visit);
  }
  return node;
}

/** Every Recipe the page describes in its tags, in the shape of JSON-LD nodes. */
export function markupRecipes(page: El): Json[] {
  const byId = (id: string): El | null => {
    let found: El | null = null;
    walk(page, (el) => {
      if (!found && el.raw.includes(id) && attr(el, 'id') === id) found = el;
      return !found;
    });
    return found;
  };
  const recipes: Json[] = [];
  for (const vocabulary of [MICRODATA, RDFA, MICROFORMAT]) {
    walk(page, (el) => {
      const type = vocabulary.type(el);
      if (type === null || !/(?:^|\s)recipe$/i.test(type)) return true;
      const node = readItem(el, 'Recipe', vocabulary, byId);
      const known = recipes.find((r) => r.name === node.name);
      // The same recipe in a second language: only what the first did not say.
      if (known) for (const [key, value] of Object.entries(node)) known[key] ??= value;
      else recipes.push(node);
      return false;
    });
  }
  return recipes;
}
