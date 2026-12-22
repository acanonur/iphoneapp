/**
 * What every tab begins with: its name, and which project is on screen, which
 * is also the way to the others.
 *
 * The project stands at the top of every tab, so it is always plain whose list
 * something is about to be written on.
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStore } from '../store/useStore.js';
import { Avatars, Row, ScreenHeader, pressedStyle } from '../ui/components.js';
import { ChevronDownIcon } from '../ui/icons.js';
import { colors, fonts, spacing } from '../ui/theme.js';

export function ProjectPill() {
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
        { maxWidth: 230 * Math.max(1, fontScale) },
        !alone && { paddingLeft: 8 },
        pressed && pressedStyle,
      ]}
    >
      {alone ? null : <Avatars members={members} size={24} max={3} ground={colors.roofRaised} />}
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
      <ChevronDownIcon size={16} color={colors.onRoofMuted} strokeWidth={2.4} />
    </Pressable>
  );
}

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
  const alone = useStore((state) => state.alone);
  // What a project with a short name takes, or with the first few letters of a longer one.
  const room = (alone ? 118 : 172) + (action ? 48 : 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.roof }} edges={['top', 'left', 'right']}>
      {title ? (
        <ScreenHeader
          title={title}
          room={room}
          right={
            <Row gap={spacing.xs} style={{ flexShrink: 1 }}>
              {action}
              <ProjectPill />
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
    gap: 8,
    flexShrink: 1,
    minHeight: 44,
    paddingLeft: 16,
    paddingRight: 13,
    borderRadius: 22,
    backgroundColor: colors.roofRaised,
  },
  name: { fontFamily: fonts.semi, fontSize: 15, lineHeight: 20, color: colors.onRoof, flexShrink: 1 },
});
