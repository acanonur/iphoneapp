/**
 * Links on their way to the router, which gets each of them from here.
 *
 * Those that bring something to save are kept away from it. `ortak://save?text=…`
 * and the share extension's `ortak://dataUrl=…` are not the address of a screen,
 * so it would answer with its own "Unmatched Route" page in place of the whole
 * app. `useShareIntake` reads the link itself and the root layout then opens the
 * capture screen, on top of wherever the person was.
 *
 * The others have to wait while Mandalina is still opening. On an iPhone a link that
 * launches the app is passed on a moment later (see plugins/withSceneLifecycle.js),
 * and without a screen to go to the router would let it drop.
 */

import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { getShareExtensionKey } from 'expo-share-intent';
import { parseShareUrl } from '../src/share/incoming.js';

let letThrough: () => void;
const screens = new Promise<void>((resolve) => {
  letThrough = resolve;
});
let last: string | null = null;

const isToSave = (link: string): boolean =>
  parseShareUrl(link) !== null || link.includes(`dataUrl=${getShareExtensionKey()}`);

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | Promise<string> {
  last = path;
  // With nothing to go to, the router leaves an app that is already open alone.
  if (isToSave(path)) return initial ? '/' : '';
  return initial ? path : screens.then(() => path);
}

/**
 * To be called once there are screens. Returns the way to one if a link came in
 * before the router was listening, which only expo-linking still knows about.
 */
export function followLinks(): string | null {
  letThrough();
  const link = Platform.OS === 'ios' ? Linking.getLinkingURL() : null;
  return !link || link === last || isToSave(link) ? null : link.replace(/^[^:]+:\/+/, '/');
}
