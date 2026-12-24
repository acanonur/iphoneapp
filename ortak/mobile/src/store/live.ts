/** Keeps the shared projects connected while Mandalina is on screen. */

import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { LiveProjects } from '../../../shared/src/live.js';
import { projects, useStore } from './useStore.js';

const live = new LiveProjects(projects);

/** Mount once. Also makes sure everything is saved before the app is put away. */
export function useLiveProjects(): void {
  const ready = useStore((state) => state.status === 'ready');

  useEffect(() => {
    if (!ready) return undefined;

    const follow = (state: AppStateStatus): void => {
      if (state === 'active') {
        live.start();
        return;
      }
      for (const note of projects.openNotes) note.save();
      projects.flush();
      if (state === 'background') live.stop();
    };

    follow(AppState.currentState === 'background' ? 'background' : 'active');
    const appState = AppState.addEventListener('change', follow);
    const store = useStore.subscribe(() => live.follow());

    return () => {
      appState.remove();
      store();
      live.stop();
    };
  }, [ready]);
}

/** Tell the others what this person is doing ("shopping"), or, with '', that it is over. */
export function announcePresence(projectId: string, context: string): void {
  live.announce(projectId, context);
}
