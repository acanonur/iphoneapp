/**
 * Which project is on screen, and the way to the others.
 *
 * It sits at the top of every tab, so it is always plain whose list something
 * is about to be written on.
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useStore } from '../store/useStore.js';
import { Avatars, Row, ScreenHeader } from '../ui/components.js';
import { ChevronDownIcon } from '../ui/icons.js';
import { colors, fonts, radius, spacing } from '../ui/theme.js';

export function ProjectPill() {
  const router = useRouter();
  const name = useStore((state) => state.project.name);
  const members = useStore((state) => state.members);
  const alone = useStore((state) => state.alone);

  return (
    <Pressable
      onPress={() => router.push('/projects')}
      accessibilityRole="button"
      accessibilityLabel={`${name}. Change project`}
      hitSlop={6}
      style={({ pressed }) => [styles.pill, pressed && { opacity: 0.7 }]}
    >
      {alone ? null : <Avatars members={members} size={22} max={3} ground={colors.surfaceAlt} />}
      <Text style={styles.name} numberOfLines={1}>
        {name}
      </Text>
      <ChevronDownIcon size={14} color={colors.textMuted} />
    </Pressable>
  );
}

/** The title bar of a tab. `action` goes in front of the project's name. */
export function TabHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <ScreenHeader
      title={title}
      right={
        <Row gap={spacing.md} style={{ flexShrink: 1 }}>
          {action}
          <ProjectPill />
        </Row>
      }
    />
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    maxWidth: 220,
    minHeight: 36,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
  },
  name: { fontFamily: fonts.headingSemi, fontSize: 14, lineHeight: 18, color: colors.text, flexShrink: 1 },
});
