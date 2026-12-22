/**
 * The folder that the app and its share extension have in common. Only iOS
 * has one; everywhere else the inbox is simply empty.
 */

import { Directory, File, Paths } from 'expo-file-system';

/** As in plugins/withShareExtension.js. */
const APP_GROUP = 'group.com.canonur.tutam';

function inbox(): Directory | null {
  const container = Paths.appleSharedContainers[APP_GROUP];
  if (!container) return null;
  const folder = new Directory(container, 'inbox');
  return folder.exists ? folder : null;
}

/** The files people shared, as name and content. One that cannot be read right now is left for the next time. */
export function readFiles(): { name: string; content: string }[] {
  const files: { name: string; content: string }[] = [];
  try {
    for (const file of inbox()?.list() ?? []) {
      if (!(file instanceof File) || !file.name.endsWith('.json')) continue;
      try {
        files.push({ name: file.name, content: file.textSync() });
      } catch {
        // Protected while the phone is locked, or still being written.
      }
    }
  } catch {
    // No folder, no files.
  }
  return files;
}

/** Puts new content into one of them. Should that fail, the old content is still there. */
export function writeFile(name: string, content: string): void {
  try {
    const folder = inbox();
    if (folder) new File(folder, name).write(content);
  } catch {
    // Not written: what was shared is kept, what was typed is not.
  }
}

export function deleteFile(name: string): void {
  try {
    const folder = inbox();
    if (folder) new File(folder, name).delete();
  } catch {
    // Already gone.
  }
}
