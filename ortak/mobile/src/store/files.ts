/**
 * Where this phone keeps everything.
 *
 * A folder of its own inside the app's documents, which means it is included in
 * the phone's backup and goes when the app is deleted.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import type { Files } from '../../../shared/src/documents.js';
import type { LegacyState } from '../../../shared/src/projects.js';

/** Called what the app was called when this was written. Nobody sees it, and under another name it would be empty. */
const folder = new Directory(Paths.document, 'hane');

export const phoneFiles: Files = {
  list() {
    folder.create({ intermediates: true, idempotent: true });
    return folder.list().map((item) => item.name);
  },
  read: (name) => new File(folder, name).text(),
  write: (name, text) => new File(folder, name).write(text),
  remove: (name) => new File(folder, name).delete(),
};

/** Where versions before 0.2 kept the one project they could hold. */
const LEGACY_KEYS = {
  state: 'ortak:state:v1',
  settings: 'ortak:calendar:v1',
  reminders: 'ortak:reminders:v1',
};

export async function readLegacyState(): Promise<LegacyState | null> {
  const read = async (key: string): Promise<object | undefined> => {
    const text = await AsyncStorage.getItem(key);
    return text ? (JSON.parse(text) as object) : undefined;
  };
  try {
    const state = await read(LEGACY_KEYS.state);
    if (!state) return null;
    return {
      ...state,
      settings: await read(LEGACY_KEYS.settings),
      reminders: (await read(LEGACY_KEYS.reminders)) as Record<string, string> | undefined,
    };
  } catch {
    return null;
  }
}

export async function forgetLegacyState(): Promise<void> {
  await AsyncStorage.multiRemove(Object.values(LEGACY_KEYS));
}
