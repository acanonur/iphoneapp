/**
 * Development only, and not in release builds: app/_layout.tsx loads this only
 * when `__DEV__` is true. It lets scripts/store-screenshots.mjs move the app
 * between screens; see screenshotDriver.ts for how. It does nothing unless that
 * script has left its server address in the app's storage.
 */

import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, type Href } from 'expo-router';
import { startScreenshotDriver } from './screenshotDriver';

/** Where the script leaves the address of its server. */
const SERVER_KEY = 'tutam:screenshots';

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function show(path: string): Promise<void> {
  // Back to the first screen of the stack, so every request starts from the same place.
  if (router.canDismiss()) router.dismissAll();
  await wait(250);
  router.navigate(path as Href);
  // Let the screen animate in before the script is told it is there.
  await wait(400);
}

export default function ScreenshotDriver(): null {
  useEffect(
    () =>
      startScreenshotDriver({
        readServer: () => AsyncStorage.getItem(SERVER_KEY),
        getJson: async (url) => (await fetch(url)).json(),
        show,
        wait,
      }),
    [],
  );
  return null;
}
