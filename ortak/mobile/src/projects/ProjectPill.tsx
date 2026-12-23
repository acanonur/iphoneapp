/**
 * What every tab begins with: its name, and which project is on screen, which
 * is also the way to the others.
 *
 * The project stands at the top of every tab, so it is always plain whose list
 * something is about to be written on.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from '../store/useStore.js';
import { Avatars, Row, ScreenHeader, TITLE_GROWS, pressedStyle } from '../ui/components.js';
import { ChevronDownIcon } from '../ui/icons.js';
import { COLUMN, colors, fonts, spacing, typography } from '../ui/theme.js';

/** `most` is how wide it can get, where that is less than usual. */
export function ProjectPill({ most = Infinity }: { most?: number }) {
  const router = useRouter();
  const name = useStore((state) => state.project.name);
  const members = useStore((state) => state.members);
  const alone = useStore((state) => state.alone);
  const { fontScale } = useWindowDimensions();

  return (
    <Pressable
      onPress={() => router.push('/projects')}
      accessibilityRole="button"
      accessibilityLabel={`${name}. Change project`}
      style={({ pressed }) => [
        styles.pill,
        { maxWidth: Math.min(most, 240 * Math.max(1, fontScale)) },
        alone ? { paddingLeft: 16 } : null,
        pressed && pressedStyle,
      ]}
    >
      {alone ? null : (
        <View style={{ marginRight: 3 }}>
          <Avatars members={members} size={24} max={3} ground={colors.roofRaised} />
        </View>
      )}
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
      <ChevronDownIcon size={16} color={colors.onRoofMuted} strokeWidth={2.4} />
    </Pressable>
  );
}

/** How large the title of a tab is, and how small it can get. */
const LARGE = typography.title.fontSize;
const SMALL = 26;
/** "Calendar", the widest of them, takes this many times its size, less what its letters are moved together. */
const WIDEST = 4.49;
const TOGETHER = 4;

/**
 * A tab. Its title bar stays where it is while the page in it scrolls; Today
 * has none, as it says hello instead. `action` goes in front of the project.
 */
export function TabScreen({
  title,
  action,
  children,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const pill = useRef<View>(null);
  const [taken, setTaken] = useState(0);
  // Before anything is drawn.
  useLayoutEffect(() => pill.current?.measure((_x, _y, wide) => setTaken(wide)), []);

  // The title gives way to the project next to it, whose name says whose list
  // this is: on every tab as much as on Calendar, so that it does not jump from
  // one to the next. Where even that leaves too little for a name, on a very
  // small phone or with large text, the project goes below.
  const line = Math.min(width, COLUMN.maxWidth) - 2 * spacing.lg - spacing.md + TOGETHER;
  const step = WIDEST * Math.min(TITLE_GROWS, Math.max(1, fontScale));
  const rest = line - SMALL * step;
  // What was measured has been rounded to whole dots.
  const fits = Math.floor((line - taken + 1) / step);
  const below = fits < SMALL;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.roof }} edges={['top', 'left', 'right']}>
      {title ? (
        <ScreenHeader
          title={title}
          size={below ? LARGE : Math.min(LARGE, fits)}
          below={below}
          right={
            <Row gap={spacing.xs} style={{ maxWidth: '100%' }}>
              {/* The picture on it has room of its own at its sides. */}
              {action ? <View style={{ marginHorizontal: -6 }}>{action}</View> : null}
              <View
                ref={pill}
                onLayout={({ nativeEvent }) => setTaken(nativeEvent.layout.width)}
                style={{ flexShrink: 1 }}
              >
                <ProjectPill most={rest < 200 * fontScale ? undefined : rest} />
              </View>
            </Row>
          }
        />
      ) : null}
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minHeight: 44,
    paddingLeft: 7,
    paddingRight: 12,
    borderRadius: 22,
    backgroundColor: colors.roofRaised,
  },
  name: { fontFamily: fonts.semi, fontSize: 15, lineHeight: 20, color: colors.onRoof, flexShrink: 1 },
});
