/**
 * The day drawn as a strip of blocks.
 *
 * Borrowed from Structured, whose good idea is that free time should be as
 * visible as booked time. A list tells you what you have on; this tells you
 * that the afternoon is wide open, which is the thing you actually plan around.
 *
 * A plan is a block in the colour of whoever made it, and a longer plan is a
 * taller block. Free time is only the line that runs on to the next one, and
 * always as long: it shares the screen with the to-do list, which an empty
 * afternoon would otherwise push out of sight. What a block says may need more
 * room than that, with large text, and gets it.
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type TextStyle } from 'react-native';
import { formatDuration, type DayTimeline, type TimelineBlock } from '../../../shared/src/timeline.js';
import { Card, Muted, Row, pressedStyle, useRoomFor } from './components.js';
import { AlertIcon, PinIcon } from './icons.js';
import { colors, clockTime, fonts, memberTint, radius, typography } from './theme.js';

/** Pixels per minute. */
const SCALE = 0.66;
/** Two lines of text, and a thumb. */
const MIN_HEIGHT = 56;

export function Timeline({
  timeline,
  memberColors = {},
  memberNames = {},
  onPressEvent,
  onPressGap,
}: {
  timeline: DayTimeline;
  /** userId → colour, for other people's commitments. */
  memberColors?: Record<string, string>;
  /** What people and other projects are called. */
  memberNames?: Record<string, string>;
  onPressEvent?: (eventId: string) => void;
  onPressGap?: (block: TimelineBlock) => void;
}) {
  const textScale = Math.min(2, Math.max(1, useWindowDimensions().fontScale));

  // A day with nothing in it is not an empty block list: the free-time pass
  // fills the whole 7am–11pm window with one gap, which drew one single box
  // and made this empty state unreachable. Gaps are only meaningful next to
  // something they are a gap *between*.
  const hasCommitments = timeline.blocks.some((block) => block.kind !== 'gap');

  if (!hasCommitments && timeline.allDay.length === 0) return <Muted>Nothing planned today.</Muted>;

  // As wide as "12:30 PM" needs it, where that is how hours are written.
  const longest = Math.max(...timeline.blocks.map((block) => clockTime(block.startsAt).length));
  const rail = Math.ceil(longest * 8.4 * textScale);

  return (
    <Card style={styles.day}>
      {timeline.allDay.map((event) => (
        <View key={event.id} style={[styles.allDay, { backgroundColor: memberTint(event.color) }]}>
          <PinIcon size={17} color={colors.text} strokeWidth={2.1} />
          <Text style={styles.allDayTitle}>{event.title}</Text>
        </View>
      ))}

      {hasCommitments ? (
        <>
          {timeline.blocks.map((block, index) => (
            <View key={index} style={styles.slot}>
              <Text
                style={[typography.tiny, styles.time, { width: rail }, block.kind === 'event' && styles.timeOfPlan]}
                numberOfLines={1}
                maxFontSizeMultiplier={2}
              >
                {clockTime(block.startsAt)}
              </Text>
              <Block
                block={block}
                memberColors={memberColors}
                memberNames={memberNames}
                onPressEvent={onPressEvent}
                onPressGap={onPressGap}
              />
            </View>
          ))}

          <View style={styles.sums}>
            <Text style={typography.tiny}>{formatDuration(timeline.busyMinutes)} committed</Text>
            <Text style={typography.tiny}>{formatDuration(timeline.freeMinutes)} free</Text>
          </View>
        </>
      ) : null}
    </Card>
  );
}

/** "09:00–10:00 · Clinic · clashes" */
function details({ whole, location, overlapping }: TimelineBlock): string[] {
  return [
    whole ? `${clockTime(whole.startsAt)}–${clockTime(whole.endsAt)}` : '',
    location ?? '',
    overlapping ? 'clashes' : '',
  ].filter(Boolean);
}

function Block({
  block,
  memberColors,
  memberNames,
  onPressEvent,
  onPressGap,
}: {
  block: TimelineBlock;
  memberColors: Record<string, string>;
  memberNames: Record<string, string>;
  onPressEvent?: (eventId: string) => void;
  onPressGap?: (block: TimelineBlock) => void;
}) {
  // Where the hour leaves less than this, with the largest text, it goes above.
  const room = useRoomFor(72);

  if (block.kind === 'gap') {
    return (
      <Pressable
        onPress={onPressGap ? () => onPressGap(block) : undefined}
        accessibilityRole="button"
        style={({ pressed }) => [room, styles.gap, pressed && pressedStyle]}
      >
        <View style={styles.line} />
        <Text style={typography.tiny}>
          {formatDuration(block.minutes)} free
          {onPressGap && block.minutes >= 45 ? (
            <>
              {'  ·  '}
              <Text style={styles.invitation}>tap to plan something</Text>
            </>
          ) : null}
        </Text>
      </Pressable>
    );
  }

  const minHeight = Math.max(MIN_HEIGHT, Math.round(block.minutes * SCALE));

  if (block.kind === 'busy') {
    // Someone's own commitment, from their device calendar, or a plan in
    // another project. Only the bar at its side has their colour, which makes
    // it quieter than a plan in this one.
    const ink = (block.ownerId && memberColors[block.ownerId]) || colors.outline;
    const about = [(block.ownerId && memberNames[block.ownerId]) || '', ...details(block)].filter(Boolean);
    return (
      <View style={[room, styles.block, { minHeight, backgroundColor: colors.elsewhere }]}>
        <Bar block={block} ink={ink} />
        <View style={styles.words}>
          <Title block={block} style={styles.busyTitle}>
            {block.title ?? 'Busy'}
          </Title>
          {about.length > 0 ? (
            <Text style={typography.tiny} numberOfLines={2}>
              {about.join(' · ')}
            </Text>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPressEvent && block.eventId ? () => onPressEvent(block.eventId!) : undefined}
      accessibilityRole="button"
      style={({ pressed }) => [
        room,
        styles.block,
        { minHeight, backgroundColor: memberTint(block.color) },
        pressed && pressedStyle,
      ]}
    >
      <Bar block={block} ink={block.color ?? colors.outline} />
      <View style={styles.words}>
        <Title block={block} style={typography.subheading}>
          {block.title}
        </Title>
        <Text style={[typography.tiny, styles.onTint]} numberOfLines={2}>
          {details(block).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

/** Down the side of a block. A clash is marked in red, whoever's block it is. */
function Bar({ block, ink }: { block: TimelineBlock; ink: string }) {
  return <View style={[styles.bar, { backgroundColor: block.overlapping ? colors.danger : ink }]} />;
}

function Title({ block, style, children }: { block: TimelineBlock; style: TextStyle; children: ReactNode }) {
  const title = (
    <Text style={[style, { flexShrink: 1 }]} numberOfLines={2}>
      {children}
    </Text>
  );
  if (!block.overlapping) return title;
  return (
    <Row gap={6}>
      <AlertIcon size={17} color={colors.danger} />
      {title}
    </Row>
  );
}

const styles = StyleSheet.create({
  day: { paddingTop: 12, paddingHorizontal: 14, paddingBottom: 14, gap: 4 },
  allDay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 4,
  },
  allDayTitle: {
    fontFamily: fonts.semi,
    fontSize: 15,
    lineHeight: 20,
    color: colors.text,
    flexShrink: 1,
  },
  slot: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 },
  time: { paddingTop: 2 },
  timeOfPlan: { fontFamily: fonts.semi, color: colors.text },
  gap: { minHeight: 44, justifyContent: 'center', paddingLeft: 20 },
  // On one axis with the bars.
  line: { position: 'absolute', left: 8, top: 0, bottom: 0, width: 2, backgroundColor: colors.line },
  invitation: { fontFamily: fonts.semi, color: colors.accentText },
  block: {
    flexDirection: 'row',
    gap: 9,
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingLeft: 7,
    paddingRight: 12,
  },
  bar: { width: 4, borderRadius: 2 },
  words: { flex: 1, justifyContent: 'center' },
  busyTitle: { fontFamily: fonts.semi, fontSize: 15.5, lineHeight: 20, color: colors.text },
  onTint: { color: colors.text, opacity: 0.85 },
  sums: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    paddingTop: 6,
    paddingHorizontal: 2,
  },
});
