import { describe, expect, it } from 'vitest';
import { closeShoppingRun, liveShoppingItems, shoppingSuggestions } from '../src/shopping.js';
import type { ShoppingItem } from '../src/types.js';

let next = 0;
function item(partial: Partial<ShoppingItem>): ShoppingItem {
  return {
    id: `i${next++}`,
    spaceId: 's',
    rev: 0,
    updatedAt: 1,
    deleted: false,
    createdBy: 'me',
    name: 'Milk',
    quantity: null,
    category: null,
    store: null,
    checked: false,
    checkedBy: null,
    checkedAt: null,
    priceCents: null,
    note: null,
    position: 0,
    runId: null,
    ...partial,
  };
}

const bought = (name: string, at: number, more: Partial<ShoppingItem> = {}) =>
  item({ name, checked: true, checkedAt: at, runId: `run-${at}`, ...more });

describe('closeShoppingRun', () => {
  it('files the ticked items and leaves the rest on the list', () => {
    const items = [
      item({ id: 'milk', checked: true, priceCents: 129 }),
      item({ id: 'bread', name: 'Bread' }),
      item({ id: 'eggs', name: 'Eggs', checked: true }),
    ];
    const { rows, totalCents } = closeShoppingRun(items, 'run-1', { eggs: 299 });

    expect(rows.map((row) => row.id)).toEqual(['milk', 'eggs']);
    expect(rows.every((row) => row.runId === 'run-1')).toBe(true);
    expect(totalCents).toBe(428);
  });

  it('does not touch items from an earlier shop or deleted ones', () => {
    const items = [bought('Milk', 1), item({ checked: true, deleted: true })];
    expect(closeShoppingRun(items, 'run-2').rows).toEqual([]);
    expect(liveShoppingItems(items)).toEqual([]);
  });
});

describe('shoppingSuggestions', () => {
  it('offers what was bought more than once, most often first', () => {
    const items = [
      bought('Milk', 1),
      bought('Milk', 2),
      bought('Bread', 1),
      bought('Bread', 2),
      bought('Bread', 3),
      bought('Candles', 1),
    ];
    expect(shoppingSuggestions(items).map((s) => [s.name, s.times])).toEqual([
      ['Bread', 3],
      ['Milk', 2],
    ]);
  });

  it('leaves out what is already on the list, however it is spelled', () => {
    const items = [bought('Süt', 1), bought('süt', 2), item({ name: 'SUT ' })];
    expect(shoppingSuggestions(items)).toEqual([]);
  });

  it('uses the most recent spelling and category', () => {
    const items = [
      bought('milk', 1, { category: null }),
      bought('Milk 1.5%', 9),
      bought('Milk', 5, { category: 'Dairy' }),
    ];
    expect(shoppingSuggestions(items)).toEqual([
      { name: 'Milk', category: 'Dairy', times: 2, lastBought: 5 },
    ]);
  });

  it('stops at the limit', () => {
    const items = Array.from({ length: 30 }, (_, i) => [bought(`Item ${i}`, 1), bought(`Item ${i}`, 2)]).flat();
    expect(shoppingSuggestions(items)).toHaveLength(20);
    expect(shoppingSuggestions(items, 5)).toHaveLength(5);
  });
});
