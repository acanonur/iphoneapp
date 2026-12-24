/**
 * Catching things shared into Mandalina from other apps.
 *
 * This is the quick way to keep a single WhatsApp message — the plumber's
 * number, the Airbnb link, the address for Saturday — without exporting a whole
 * chat: long-press the message in WhatsApp → Share → Mandalina. Sharing an exported
 * chat `.txt` works the same way and goes straight to the import screen.
 *
 * Two mechanisms, because they cover different routes in:
 *
 *  - **A real share-sheet target**, via `expo-share-intent`. Its config plugin
 *    registers an Android `ACTION_SEND` filter, and could add an iOS share
 *    extension. That one is off, because signing it takes a paid Apple account:
 *    see "App Groups" in docs/running-in-xcode.md.
 *
 *  - **Deep links** (`ortak://save?text=…&url=…`), which is what an iOS
 *    Shortcut targets and what makes the "Save to Mandalina" recipe in the README
 *    work without any custom build at all.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import { useShareIntent as useNativeShareIntent } from 'expo-share-intent';
import { extractUrl } from '../../../shared/src/linkMetadata.js';

export interface SharedFile {
  fileName: string;
  mimeType: string;
  path: string;
}

/** What something can be saved as. */
export type Destination = 'note' | 'link' | 'task' | 'shopping' | 'archive';

export interface SharedPayload {
  /** Only for one that is given back, with what was typed and chosen in the meantime. */
  title?: string;
  chosen?: { projectId: string; destination: Destination };
  text: string | null;
  url: string | null;
  /** Files that came with the share — a WhatsApp export lands here. */
  files: SharedFile[];
  /** Where it came from, when the sharing app tells us. */
  source: string | null;
}

/**
 * Pull a payload out of an `ortak://save?...` deep link. One with nothing in it
 * still counts: the capture screen opens empty, ready for pasting.
 */
export function parseShareUrl(incoming: string): SharedPayload | null {
  try {
    // Not `Linking.parse`: it decodes the text twice, and so gives up on any
    // message with a % sign in it.
    const { hostname, pathname, searchParams } = new URL(incoming);
    // `ortak://save?text=…` has no path at all: a custom scheme with no
    // authority puts "save" in the *hostname*, and only the triple-slashed
    // `ortak:///save` fills in the path. Reading the path alone rejected every
    // link the documented iOS Shortcut produces.
    const segment = (pathname.split('/').pop() || hostname).toLowerCase();
    if (segment !== 'save' && segment !== 'share') return null;

    return {
      text: searchParams.get('text'),
      url: searchParams.get('url'),
      files: [],
      source: searchParams.get('source'),
    };
  } catch {
    return null;
  }
}

/** A shared file that looks like a WhatsApp "Export chat" result. */
export function chatExportFile(payload: SharedPayload): SharedFile | null {
  return (
    payload.files.find(
      (file) =>
        file.mimeType?.startsWith('text/') ||
        /\.txt$/i.test(file.fileName ?? '') ||
        /^_chat\.txt$/i.test(file.fileName ?? ''),
    ) ?? null
  );
}

/** What there is to save, as one text. */
export function textOf({ text, url }: SharedPayload): string {
  // The share sheet names a link that is in the text once more by itself.
  if (text && url && text.includes(url.replace(/\/$/, ''))) return text;
  return [text, url].filter(Boolean).join('\n');
}

/** Guess what the person meant to save, so that the capture screen opens on the right thing. */
export function classifyShare(payload: SharedPayload): 'link' | 'note' {
  if (payload.url) return 'link';
  if (payload.text && extractUrl(payload.text) && payload.text.trim().length < 400) return 'link';
  return 'note';
}

/**
 * What has been shared and not been dealt with, oldest first, held outside React.
 *
 * Intake and consumption happen in two different places: the intake hook has to
 * be mounted once, high up and permanently, or the native module is never
 * drained and deep links are never heard; the capture screen that consumes the
 * payload is pushed afterwards and mounts later. A module-level store lets the
 * root layout produce and the screen consume without either having to own the
 * other.
 *
 * It is a list, because people share the next message before they have saved the
 * last one, or while the word that it is saved is still on the screen.
 */
let waiting: readonly SharedPayload[] = [];
const subscribers = new Set<() => void>();

function setWaiting(payloads: readonly SharedPayload[]): void {
  waiting = payloads;
  for (const notify of subscribers) notify();
}

function subscribe(notify: () => void): () => void {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
}

export function useWaitingShares(): readonly SharedPayload[] {
  return useSyncExternalStore(
    subscribe,
    () => waiting,
    () => waiting,
  );
}

const arrived = (payload: SharedPayload): void => setWaiting([...waiting, payload]);

/** Take one off the list, for the screen that has it now. */
export const takeShare = (payload: SharedPayload): void => setWaiting(waiting.filter((other) => other !== payload));

/** Put one back, because its screen had to go before it was saved. */
export const giveBackShare = (payload: SharedPayload): void => setWaiting([payload, ...waiting]);

/**
 * Drain incoming shares into the store above.
 *
 * Mount exactly once, in the root layout. Covers a cold start (the app was
 * launched by the share) and a warm one (it was already open), over both the
 * native share sheet and the `ortak://save?…` deep link the Shortcut uses.
 */
export function useShareIntake(): void {
  // Returns an inert default when the native module is absent (Expo Go, or a
  // build made before the plugin was added), so this is always safe to call.
  const { hasShareIntent, shareIntent, resetShareIntent } = useNativeShareIntent({
    resetOnBackground: true,
  });

  // Deep links, for the Shortcut route.
  useEffect(() => {
    let cancelled = false;
    let heard = false;

    void Linking.getInitialURL().then((initial) => {
      // On an iPhone a link that launches the app is passed on a moment later
      // (see plugins/withSceneLifecycle.js). If that was before anything here
      // was listening, only expo-linking still knows it.
      const url = initial ?? (Platform.OS === 'ios' && !heard ? Linking.getLinkingURL() : null);
      if (cancelled || !url) return;
      const parsed = parseShareUrl(url);
      if (parsed) arrived(parsed);
    });

    const subscription = Linking.addEventListener('url', (event) => {
      heard = true;
      const parsed = parseShareUrl(event.url);
      if (parsed) arrived(parsed);
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  // The native share sheet. Depend on the primitives rather than the intent
  // object, whose identity changes on every render of the underlying hook.
  const text = shareIntent?.text ?? null;
  const webUrl = shareIntent?.webUrl ?? null;
  const files = shareIntent?.files ?? null;
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!hasShareIntent) {
      handled.current = null;
      return;
    }

    const shared: SharedFile[] = (files ?? []).map((file) => ({
      fileName: file.fileName,
      mimeType: file.mimeType,
      path: file.path,
    }));

    if (!text && !webUrl && shared.length === 0) return;

    // This can run again before the reset below has got through.
    const fingerprint = `${text ?? ''}|${webUrl ?? ''}|${shared.map((f) => f.path).join(',')}`;
    if (handled.current === fingerprint) return;
    handled.current = fingerprint;

    arrived({ text, url: webUrl, files: shared, source: 'share-sheet' });
    resetShareIntent();
  }, [hasShareIntent, text, webUrl, files, resetShareIntent]);
}
