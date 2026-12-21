import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * The time, current to the minute, so that a screen left open overnight wakes
 * up in the right day.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = (): void => setNow(Date.now());
    const timer = setInterval(tick, 60_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      appState.remove();
    };
  }, []);

  return now;
}
