/**
 * Keeps the phone's calendar and reminders in line with Mandalina while it is open.
 */

import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { DeviceCopies, type CopyTrouble, type CopyWhat } from '../../../shared/src/deviceCopies.js';
import type { Project } from '../../../shared/src/projects.js';
import { projects, useStore } from '../store/useStore.js';
import { phoneCalendar, phoneReminders } from './deviceCalendar.js';

const watchers = new Set<() => void>();
const copies = new DeviceCopies(projects, { calendar: phoneCalendar, reminders: phoneReminders }, () => {
  for (const notify of watchers) notify();
});

/** Long enough to have finished with a thing, short enough not to forget it. */
const SETTLE_MS = 1_500;
/** Busy times go out of date without anybody touching Mandalina. */
const LOOK_AGAIN_MS = 5 * 60_000;

/** Mount once, in the root layout. */
export function useDeviceCopies(): void {
  const ready = useStore((state) => state.status === 'ready');

  useEffect(() => {
    if (!ready) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = (): void => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const now = (): void => {
      stop();
      void copies.run();
    };
    const soon = (): void => {
      stop();
      timer = setTimeout(now, SETTLE_MS);
    };

    soon();
    const store = useStore.subscribe((state, before) => {
      if (state.projects !== before.projects) soon();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') lookAgain();
      // Put away right after writing something down. There may be no later.
      else if (state === 'background' && timer) now();
    });
    const again = setInterval(() => void copies.run(), LOOK_AGAIN_MS);

    return () => {
      stop();
      clearInterval(again);
      store();
      appState.remove();
    };
  }, [ready]);
}

/** Somebody may have changed something in the phone's settings or calendar. */
export function lookAgain(): void {
  void copies.run({ returning: true });
}

/** Why something does not work in the project on screen the way it was chosen. */
export function useCopyTrouble(what: CopyWhat): CopyTrouble | null {
  const id = useStore((state) => state.project.id);
  return useSyncExternalStore(
    (notify) => {
      watchers.add(notify);
      return () => watchers.delete(notify);
    },
    () => copies.trouble(id, what),
  );
}

/**
 * Do something that may take a project off this phone, such as leaving it, and
 * if it did, take what it still had coming up out of the calendar.
 */
export async function lettingGo(
  project: Project,
  act: () => Project | undefined | Promise<Project | undefined>,
): Promise<void> {
  // While a server answers, more of it may be written there.
  const last = await act();
  if (!projects.get(project.id)) await copies.takeOut(last ?? project);
}
