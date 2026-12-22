/**
 * Notices what was shared with Tutam, and opens it.
 *
 * The extension saves a file and then brings the app to the front with
 * `tutam://import`. iOS may refuse the second part, so the app looks into the
 * folder whenever it comes to the front, however that happened.
 *
 * One recipe that was shared just now opens by itself. Anything else waits on
 * the home screen: several at once, one from yesterday, or one that arrives
 * while another recipe is being written.
 */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import * as Linking from 'expo-linking';
import { usePathname, useRouter } from 'expo-router';
import { useInbox } from './inbox';

/** After this long, nobody is waiting for the recipe any more. It also ends a loop, should reading one ever crash. */
const JUST_NOW = 5 * 60_000;

export function ShareListener() {
  const router = useRouter();
  const pathname = usePathname();
  const isEditing = useRef(false);
  isEditing.current = pathname.startsWith('/edit/');

  useEffect(() => {
    const look = () => {
      const [item, ...more] = useInbox.getState().refresh();
      if (!item || more.length > 0 || isEditing.current) return;
      if (Math.abs(Date.now() - item.createdAt) > JUST_NOW) return;
      router.push({ pathname: '/edit/[id]', params: { id: 'new', shared: item.id } });
    };
    look();
    const front = AppState.addEventListener('change', (state) => {
      if (state === 'active') look();
    });
    // The app may be in front already when the extension closes: on an iPad, side by side with Safari.
    const link = Linking.addEventListener('url', ({ url }) => {
      if (url.startsWith('tutam://import')) look();
    });
    return () => {
      front.remove();
      link.remove();
    };
  }, [router]);

  return null;
}
