import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BLANK } from '../src/logic/recipeForm';

/** The folder that the app and the share extension have in common. */
const folder = new Map<string, string>();
vi.mock('../src/share/files', () => ({
  readFiles: () => [...folder].map(([name, content]) => ({ name, content })),
  writeFile: (name: string, content: string) => void folder.set(name, content),
  deleteFile: (name: string) => void folder.delete(name),
}));
const { useInbox } = await import('../src/share/inbox');
const inbox = () => useInbox.getState();

const share = (name: string, item: object) => folder.set(name, JSON.stringify(item));

beforeEach(() => {
  folder.clear();
  inbox().refresh();
});

describe('the inbox', () => {
  it('says what is new, the oldest first, and clears away what cannot be read', () => {
    share('2.json', { url: 'https://example.com/b', createdAt: 2 });
    share('1.json', { url: 'https://example.com/a', createdAt: 1 });
    folder.set('0.json', '{');
    expect(
      inbox()
        .refresh()
        .map((item) => item.id),
    ).toEqual(['1.json', '2.json']);
    expect(folder.has('0.json')).toBe(false);
    expect(inbox().refresh()).toEqual([]);
    share('3.json', { text: 'soup', createdAt: 3 });
    expect(
      inbox()
        .refresh()
        .map((item) => item.id),
    ).toEqual(['3.json']);
    expect(inbox().items).toHaveLength(3);
  });

  it('puts a recipe off with its form, also when the app is closed in between', () => {
    share('1.json', { url: 'https://example.com/a', html: '<p>a</p>', createdAt: 1 });
    inbox().refresh();
    const form = { ...BLANK, title: 'Çorba', steps: 'Kendi usulüm.' };
    inbox().keep('1.json', form);
    expect(inbox().items[0]).toMatchObject({ url: 'https://example.com/a', form });
    // Started again, the app knows only the files.
    useInbox.setState({ items: [] });
    inbox().refresh();
    expect(inbox().items).toEqual([
      { id: '1.json', url: 'https://example.com/a', html: '<p>a</p>', createdAt: 1, form },
    ]);
  });

  it('forgets what was saved or thrown away', () => {
    share('1.json', { url: 'https://example.com/a', createdAt: 1 });
    inbox().refresh();
    inbox().remove('1.json');
    inbox().keep('1.json', BLANK);
    expect(folder.size).toBe(0);
    expect(inbox().items).toEqual([]);
  });
});
