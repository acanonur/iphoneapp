/**
 * Lists that a search result can open.
 *
 * The id of what was found is in the address, as `found`. The list may be long,
 * so the row it belongs to brings itself into view.
 */

import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { Dimensions, ScrollView, View, type ScrollViewProps } from 'react-native';
import { useLocalSearchParams, useNavigation } from 'expo-router';

const Show = createContext<(row: View) => void>(() => undefined);

/** The part of a screen that scrolls, if there are such rows in it. */
export function FindablePage({ children, ...props }: ScrollViewProps) {
  const page = useRef<ScrollView>(null);
  const content = useRef<View>(null);

  const show = useCallback((row: View) => {
    if (!content.current) return;
    // A third of the way down, so that one sees what comes before it as well.
    row.measureLayout(content.current, (_x, y) =>
      page.current?.scrollTo({ y: y - Dimensions.get('window').height / 3, animated: false }),
    );
  }, []);

  return (
    <ScrollView ref={page} {...props}>
      <View ref={content} collapsable={false}>
        <Show.Provider value={show}>{children}</Show.Provider>
      </View>
    </ScrollView>
  );
}

/** Goes inside a row, and takes up no room there. `onFound` is for rows that open. */
export function Findable({ id, onFound }: { id: string; onFound?: () => void }) {
  const isIt = useLocalSearchParams<{ found?: string }>().found === id;
  const navigation = useNavigation();
  const show = useContext(Show);
  const marker = useRef<View>(null);

  useEffect(() => {
    if (!isIt) return undefined;
    onFound?.();
    // What has only just been opened is still being laid out.
    const timer = setTimeout(() => {
      if (marker.current) show(marker.current);
      // Done, and ready for the same result to be tapped again.
      navigation.setParams({ found: undefined } as never);
    }, 100);
    return () => clearTimeout(timer);
  }, [isIt]);

  return <View ref={marker} collapsable={false} style={{ position: 'absolute', top: 0 }} />;
}
