/**
 * What the share menu hands over: one file for each time someone taps
 * "Share" and "Tutam". The extension writes it (see plugins/share-extension),
 * the app reads it here.
 */

import type { Brought } from '../import/findRecipe';
import { isForm, type RecipeForm } from '../logic/recipeForm';

export interface Shared extends Brought {
  /** The name of its file. */
  id: string;
  createdAt: number;
  /** The form as it was put off. The app adds it to the file, so that nothing typed is lost. */
  form?: RecipeForm;
}

const wordsOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** The content of one file; null when it is broken, or holds nothing to read. */
export function parseShared(id: string, content: string): Shared | null {
  let item: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed !== 'object' || parsed === null) return null;
    item = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const brought: Brought = {};
  for (const part of ['url', 'text', 'title', 'html'] as const) {
    const words = wordsOf(item[part]);
    if (words) brought[part] = words;
  }
  if (!brought.url && !brought.text) return null;
  // The name begins with the time as well, should the file not say it.
  const createdAt = typeof item.createdAt === 'number' ? item.createdAt : Number.parseInt(id, 10) || 0;
  return { ...brought, ...(isForm(item.form) ? { form: item.form } : {}), id, createdAt };
}
