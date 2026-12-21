/**
 * Shopping list rules that are more than ticking a row.
 *
 * Closing a shop and suggesting what usually gets bought both work from the
 * items the phone already holds. That is deliberate: the place these are needed
 * is a supermarket basement, where nothing that asks a server first can answer.
 */

import type { ShoppingItem } from './types.js';
import { searchWords } from './search.js';

/** The same thing written slightly differently is still the same thing. */
function itemKey(name: string): string {
  return searchWords(name).join(' ') || name.trim().toLowerCase();
}

/** Items still on the list, ticked or not. */
export function liveShoppingItems<T extends Pick<ShoppingItem, 'deleted' | 'runId'>>(
  items: readonly T[],
): T[] {
  return items.filter((item) => !item.deleted && !item.runId);
}

/**
 * Close the current shop: every ticked item leaves the list and is filed under
 * `runId`. Unticked items stay, because they are still needed.
 *
 * Returns only the rows that change. An empty result means nothing was ticked.
 */
export function closeShoppingRun(
  items: readonly ShoppingItem[],
  runId: string,
  prices: Record<string, number> = {},
): { rows: ShoppingItem[]; totalCents: number } {
  const rows = liveShoppingItems(items)
    .filter((item) => item.checked)
    .map((item) => ({ ...item, priceCents: prices[item.id] ?? item.priceCents, runId }));

  return { rows, totalCents: rows.reduce((sum, row) => sum + (row.priceCents ?? 0), 0) };
}

export interface ShoppingSuggestion {
  name: string;
  category: string | null;
  times: number;
  lastBought: number | null;
}

/**
 * Things bought more than once that are not on the list right now, so a weekly
 * shop is a few taps rather than typing "milk" for the hundredth time.
 *
 * Spelling and category come from the most recent time it was bought.
 */
export function shoppingSuggestions(items: readonly ShoppingItem[], limit = 20): ShoppingSuggestion[] {
  const onList = new Set(liveShoppingItems(items).map((item) => itemKey(item.name)));
  const bought = new Map<string, ShoppingSuggestion>();

  for (const item of items) {
    if (item.deleted || !item.runId) continue;
    const key = itemKey(item.name);
    if (onList.has(key)) continue;

    const known = bought.get(key);
    if (!known) {
      bought.set(key, {
        name: item.name,
        category: item.category,
        times: 1,
        lastBought: item.checkedAt,
      });
      continue;
    }

    known.times += 1;
    if ((item.checkedAt ?? 0) > (known.lastBought ?? 0)) {
      known.name = item.name;
      known.category = item.category;
      known.lastBought = item.checkedAt;
    }
  }

  return [...bought.values()]
    .filter((suggestion) => suggestion.times >= 2)
    .sort((a, b) => b.times - a.times || (b.lastBought ?? 0) - (a.lastBought ?? 0))
    .slice(0, limit);
}
