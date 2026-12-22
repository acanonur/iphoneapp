/**
 * Keeps the phone's calendar and reminders in line with Hane while it is open.
 */

import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { DeviceCopies, type CopyTrouble } from '../../../shared/src/deviceCopies.js';
import type { Project } from '../../../shared/src/projects.js';
import { projects, useStore } from '../store/useStore.js';
import { phoneCalendar, phoneReminders } from './deviceCalendar.js';

const watchers = new Set<() => void>();
const copies = new DeviceCopies(projects, { calendar: phoneCalendar, reminders: phoneReminders }, () => {
  for (const notify of watchers) notify();
});

/** Long enough to have finished with a thing, short enough not to forget it. */
const SETTLE_MS = 1_500;
/** Busy times go out of date without anybody touching Hane. */
const LOOK_AGAIN_MS = 5 * 60_000;

/** Mount once, in the root layout. */
export function useDeviceCopies(): void {
  const ready = useStore((state) => state.status === 'ready');

  useEffect(() => {
    if (!ready) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => void copies.run(), SETTLE_MS);
    };

    soon();
    const store = useStore.subscribe((state, before) => {
      if (state.projects !== before.projects) soon();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void copies.run({ returning: true });
    });
    const again = setInterval(() => void copies.run(), LOOK_AGAIN_MS);

    return () => {
      clearTimeout(timer);
      clearInterval(again);
      store();
      appState.remove();
    };
  }, [ready]);
}

/** Why the project on screen is not being copied as it should be. */
export function useCopyTrouble(kind: 'calendar' | 'reminders'): CopyTrouble | null {
  const id = useStore((state) => state.project.id);
  return useSyncExternalStore(
    (notify) => {
      watchers.add(notify);
      return () => watchers.delete(notify);
    },
    () => copies.trouble(id, kind),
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
