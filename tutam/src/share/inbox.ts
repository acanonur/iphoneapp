/**
 * The recipes that wait to be looked at after "Share" -> "Tutam".
 *
 * The files are the only store: nothing is copied anywhere else, and a file
 * goes away only when its recipe was saved or thrown away. So nothing is lost
 * when the app is closed in between.
 */

import { create } from 'zustand';
import type { RecipeForm } from '../logic/recipeForm';
import { deleteFile, readFiles, writeFile } from './files';
import { parseShared, type Shared } from './shared';

interface Inbox {
  /** Oldest first. */
  items: Shared[];
  /** Looks into the folder again; returns what was not there the last time. */
  refresh: () => Shared[];
  /** Puts a recipe off, with the form as it is now. */
  keep: (id: string, form: RecipeForm) => void;
  remove: (id: string) => void;
}

export const useInbox = create<Inbox>((set, get) => ({
  items: [],

  refresh() {
    const known = new Map(get().items.map((item) => [item.id, item]));
    const items: Shared[] = [];
    for (const { name, content } of readFiles()) {
      const item = known.get(name) ?? parseShared(name, content);
      if (item) items.push(item);
      else deleteFile(name);
    }
    items.sort((a, b) => a.createdAt - b.createdAt);
    const added = items.filter((item) => !known.has(item.id));
    if (added.length > 0 || items.length !== known.size) set({ items });
    return added;
  },

  keep(id, form) {
    const items = get().items.map((item) => (item.id === id ? { ...item, form } : item));
    const kept = items.find((item) => item.id === id);
    if (!kept) return;
    writeFile(id, JSON.stringify(kept));
    set({ items });
  },

  remove(id) {
    deleteFile(id);
    set({ items: get().items.filter((item) => item.id !== id) });
  },
}));
