import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMAT } from '../src/logic/oldCups';
import type { Recipe, Unit } from '../src/model/types';

const KEY = 'tutam:state:v1';
const storage = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
  },
}));
const phone = { language: 'tr' };
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: phone.language }] }));

const { useStore } = await import('../src/store/useStore');
const fresh = useStore.getState();
const store = () => useStore.getState();
/** Starts the app again with this in its storage. */
async function start(saved: object | null) {
  useStore.setState(fresh, true);
  if (saved) storage.set(KEY, JSON.stringify(saved));
  await store().hydrate();
}

const recipe = (id: string, title: string, names: [Unit | null, string][], source?: string): Recipe => ({
  id,
  kind: 'food',
  category: 'main',
  title,
  summary: '',
  servings: 4,
  prepMinutes: 0,
  cookMinutes: 0,
  difficulty: 1,
  ingredients: names.map(([unit, name]) => ({ qty: 2, unit, name })),
  steps: [],
  tags: [],
  ...(source ? { source } : {}),
});
const units = (id: string) => store().recipes[id]!.ingredients.map(({ unit }) => unit);

beforeEach(() => {
  storage.clear();
  phone.language = 'tr';
});

describe('what version 1.0 stored', () => {
  const cups: [Unit | null, string][] = [
    ['cup', 'un'],
    ['g', 'peynir'],
  ];
  const saved = {
    lang: null,
    system: 'metric',
    recipes: {
      typed: recipe('typed', 'Pide', cups),
      turkish: recipe('turkish', 'Börek', cups, 'https://example.com/borek'),
      american: recipe('american', 'Pancakes', [['cup', 'flour']], 'https://example.com/pancakes'),
    },
    favourites: ['typed'],
    hidden: ['mojito'],
    pantry: ['egg', 'yumurta'],
    shopping: [{ id: 'buy-1', name: 'un', qty: 2, unit: 'cup', done: false, recipes: ['Pide'] }],
  };

  it('keeps the cup that was meant', async () => {
    await start(saved);
    expect(units('typed')).toEqual(['glass', 'g']);
    expect(units('turkish')).toEqual(['glass', 'g']);
    expect(units('american')).toEqual(['cup']);
    expect(store().shopping[0]).toMatchObject({ name: 'un', qty: 2, unit: 'glass' });
    expect(store()).toMatchObject({ favourites: ['typed'], hidden: ['mojito'], pantry: ['egg'], hydrated: true });
  });

  it('leaves the cups of an English kitchen alone', async () => {
    phone.language = 'en';
    await start(saved);
    expect(units('typed')).toEqual(['cup', 'g']);
    expect(units('turkish')).toEqual(['glass', 'g']);
    expect(store().shopping[0]).toMatchObject({ unit: 'cup' });
  });

  it('is gone through only once', async () => {
    await start(saved);
    store().saveRecipe(recipe('later', 'Kurabiye', [['cup', 'şeker']]));
    await start(null);
    expect(units('later')).toEqual(['cup']);
    expect(units('typed')).toEqual(['glass', 'g']);
  });

  it('is taken over as it is when something in it is broken', async () => {
    await start({ ...saved, recipes: { ...saved.recipes, odd: { id: 'odd', title: 'Odd' } } });
    expect(Object.keys(store().recipes)).toEqual(['typed', 'turkish', 'american', 'odd']);
    expect(store().hydrated).toBe(true);
  });
});

describe('a first launch', () => {
  it('begins empty, in the format of today', async () => {
    await start(null);
    expect(store()).toMatchObject({ recipes: {}, format: FORMAT, hydrated: true });
  });
});

describe('importing', () => {
  it('adds, and never overwrites', async () => {
    await start(null);
    store().saveRecipe(recipe('a', 'Pide', []));
    store().importRecipes([recipe('a', 'Pide', []), recipe('', 'Kek', [])]);
    expect(Object.values(store().recipes).map(({ title }) => title)).toEqual(['Pide', 'Pide', 'Kek']);
    expect(Object.entries(store().recipes).every(([id, { id: own }]) => id !== '' && id === own)).toBe(true);
  });
});

describe('the shopping list', () => {
  it('adds up the same thing, counted in pieces or without a word for it', async () => {
    await start(null);
    const eggs = { name: 'Yumurta', qty: 2, recipes: ['Menemen'] };
    store().addShopping([{ ...eggs, unit: null }]);
    store().addShopping([{ ...eggs, name: 'yumurta', unit: 'piece', recipes: ['Kek'] }]);
    store().addShopping([{ ...eggs, unit: 'packet' }]);
    expect(store().shopping).toHaveLength(2);
    expect(store().shopping[0]).toMatchObject({ qty: 4, recipes: ['Menemen', 'Kek'] });
  });
});
