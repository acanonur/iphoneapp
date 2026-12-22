/**
 * The day drawn as a strip of proportional blocks.
 *
 * Borrowed from Structured, whose good idea is that free time should be as
 * visible as booked time. A list tells you what you have on; this tells you
 * that the afternoon is wide open, which is the thing you actually plan around.
 *
 * Blocks are laid out by duration, so a two-hour plan looks twice as long as a
 * one-hour plan. Very short blocks get a floor height so a fifteen-minute call
 * is still tappable, and free time gets a ceiling: it shares the screen with the
 * to-do list, and an empty afternoon would otherwise push that out of sight.
 * All of them grow with the text size, as a block has two lines to hold.
 */

import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { formatDuration, type DayTimeline, type TimelineBlock } from '../../../shared/src/timeline.js';
import { colors, clockTime, radius, spacing, typography } from './theme.js';

/** Pixels per minute. */
const SCALE = 0.66;
const MIN_HEIGHT = 38;
const MAX_GAP_HEIGHT = 64;

function blockHeight(block: TimelineBlock, textScale: number): number {
  const height = Math.max(MIN_HEIGHT, block.minutes * SCALE);
  return Math.round((block.kind === 'gap' ? Math.min(MAX_GAP_HEIGHT, height) : height) * textScale);
}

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
  const textScale = Math.max(1, useWindowDimensions().fontScale);

  // A day with nothing in it is not an empty block list: the free-time pass
  // fills the whole 7am–11pm window with one gap, which drew a single 634pt
  // dashed box and made this empty state unreachable. Gaps are only meaningful
  // next to something they are a gap *between*.
  const hasCommitments = timeline.blocks.some((block) => block.kind !== 'gap');

  const allDay =
    timeline.allDay.length > 0 ? (
      <View style={{ marginBottom: spacing.sm, gap: spacing.xs }}>
        {timeline.allDay.map((event) => (
          <View
            key={event.id}
            style={{
              backgroundColor: colors.accent100,
              borderRadius: radius.sm,
              paddingVertical: spacing.sm,
              paddingHorizontal: spacing.md,
            }}
          >
            <Text style={typography.small}>📌 {event.title}</Text>
          </View>
        ))}
      </View>
    ) : null;

  if (!hasCommitments) {
    return allDay ?? <Text style={typography.small}>Nothing planned today.</Text>;
  }

  return (
    <View>
      {allDay}

      <View style={{ flexDirection: 'row' }}>
        {/* The hour rail down the left, as wide as "12:30 PM" needs it. */}
        <View style={{ minWidth: 46, paddingRight: spacing.sm, gap: 2 }}>
          {timeline.blocks.map((block, index) => (
            <View key={`t-${index}`} style={{ height: blockHeight(block, textScale), paddingTop: 2 }}>
              <Text style={typography.tiny} numberOfLines={1} maxFontSizeMultiplier={2}>
                {clockTime(block.startsAt)}
              </Text>
            </View>
          ))}
        </View>

        <View style={{ flex: 1, gap: 2 }}>
          {timeline.blocks.map((block, index) => (
            <Block
              key={`b-${index}`}
              block={block}
              height={blockHeight(block, textScale)}
              memberColors={memberColors}
              memberNames={memberNames}
              onPressEvent={onPressEvent}
              onPressGap={onPressGap}
            />
          ))}
        </View>
      </View>

      <View
        style={{ marginTop: spacing.sm, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}
      >
        <Text style={typography.tiny}>{formatDuration(timeline.busyMinutes)} committed</Text>
        <Text style={typography.tiny}>{formatDuration(timeline.freeMinutes)} free</Text>
      </View>
    </View>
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
  height,
  memberColors,
  memberNames,
  onPressEvent,
  onPressGap,
}: {
  block: TimelineBlock;
  height: number;
  memberColors: Record<string, string>;
  memberNames: Record<string, string>;
  onPressEvent?: (eventId: string) => void;
  onPressGap?: (block: TimelineBlock) => void;
}) {
  if (block.kind === 'gap') {
    return (
      <Pressable
        onPress={onPressGap ? () => onPressGap(block) : undefined}
        accessibilityRole="button"
        style={({ pressed }) => ({
          height,
          borderRadius: radius.sm,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: colors.divider,
          justifyContent: 'center',
          paddingHorizontal: spacing.md,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Text style={typography.tiny} numberOfLines={2}>
          {formatDuration(block.minutes)} free
          {onPressGap && block.minutes >= 45 ? '  ·  tap to plan something' : ''}
        </Text>
      </Pressable>
    );
  }

  if (block.kind === 'busy') {
    // Someone's own commitment, from their device calendar, or a plan in
    // another project. Striped down the side in their colour and deliberately
    // quieter than a plan in this one.
    const tint = block.ownerId ? (memberColors[block.ownerId] ?? colors.textFaint) : colors.textFaint;
    const about = [(block.ownerId && memberNames[block.ownerId]) || '', ...details(block)].filter(Boolean);
    return (
      <View
        style={{
          height,
          borderRadius: radius.sm,
          backgroundColor: colors.surface,
          borderLeftWidth: 4,
          borderLeftColor: block.overlapping ? colors.danger : tint,
          justifyContent: 'center',
          paddingHorizontal: spacing.md,
        }}
      >
        <Text style={typography.small} numberOfLines={1}>
          {block.overlapping ? '⚠︎ ' : ''}
          {block.title ?? 'Busy'}
        </Text>
        {about.length > 0 ? (
          <Text style={typography.tiny} numberOfLines={1}>
            {about.join(' · ')}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPressEvent && block.eventId ? () => onPressEvent(block.eventId!) : undefined}
      accessibilityRole="button"
      style={({ pressed }) => ({
        height,
        borderRadius: radius.sm,
        // A clash is marked in the danger colour, whoever's block it is.
        backgroundColor: block.overlapping ? colors.accent200 : colors.accent100,
        borderLeftWidth: 4,
        borderLeftColor: block.overlapping ? colors.danger : (block.color ?? colors.accent),
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Text style={typography.subheading} numberOfLines={1}>
        {block.overlapping ? '⚠︎ ' : ''}
        {block.title}
      </Text>
      <Text style={typography.tiny} numberOfLines={1}>
        {details(block).join(' · ')}
      </Text>
    </Pressable>
  );
}
