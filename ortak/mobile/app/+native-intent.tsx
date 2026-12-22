/**
 * Keeps links that bring something to save away from the router.
 *
 * `ortak://save?text=…` and the share extension's `ortak://dataUrl=…` are not
 * the address of a screen, so the router would answer with its own "Unmatched
 * Route" page in place of the whole app. `useShareIntake` reads the link itself
 * and the root layout then opens the capture screen, on top of wherever the
 * person was.
 */

import { getShareExtensionKey } from 'expo-share-intent';
import { parseShareUrl } from '../src/share/incoming.js';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  const toSave = parseShareUrl(path) !== null || path.includes(`dataUrl=${getShareExtensionKey()}`);
  if (!toSave) return path;
  // With nothing to go to, the router leaves an app that is already open alone.
  return initial ? '/' : '';
}
