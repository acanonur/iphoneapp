/**
 * The calendar.
 *
 * Days are sections: a heading with the date at the right, then a card with one
 * row per plan. Each row is a grid — time, title and, when there is more than
 * one person, the avatar of whoever added it — so the times form a column you
 * can read straight down. What a time stands on has the colour of that person.
 */

import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { findFreeSlots, type Interval } from '../../../shared/src/availability.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { onCalendar } from '../../../shared/src/listed.js';
import { deviceOffset } from '../../../shared/src/localTime.js';
import type { BusyBlock, EventItem, NoteItem } from '../../../shared/src/types.js';
import { CopyNotice } from '../../src/calendar/CopyNotice.js';
import { useBusyTimes } from '../../src/calendar/useBusyTimes.js';
import { TabScreen } from '../../src/projects/ProjectPill.js';
import { describePlan, nameList } from '../../src/projects/words.js';
import { newPlan, readPlan } from '../../src/store/create.js';
import { memberColor, memberName, usePlans, useRecords, useStore } from '../../src/store/useStore.js';
import {
  Avatar,
  Body,
  Button,
  Card,
  Field,
  Muted,
  Roof,
  Row,
  Rows,
  Section,
  Seg,
  TextTabs,
  pressedStyle,
  rowStyle,
  useRoomFor,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { FileTextIcon, SearchIcon, TrashIcon, UsersIcon } from '../../src/ui/icons.js';
import {
  colors,
  clockTime,
  fonts,
  memberTint,
  radius,
  relativeDay,
  shortDate,
  spacing,
  typography,
} from '../../src/ui/theme.js';
import { askToDelete } from '../../src/util/askToDelete.js';
import { useNow } from '../../src/util/useNow.js';

/** The contexts a Fantastical-style calendar set can filter to. */
const DEFAULT_SETS = ['Home', 'Work', 'Family'];

const HOUR = 3600_000;

export default function CalendarScreen() {
  const { suggestStart, found } = useLocalSearchParams<{ suggestStart?: string; found?: string }>();
  const router = useRouter();
  const upsert = useStore((s) => s.upsert);
  const alone = useStore((s) => s.alone);
  const projectId = useStore((s) => s.project.id);
  const events = usePlans();
  const now = useNow();

  const [draft, setDraft] = useState('');
  const [chosenSet, setActiveSet] = useState<string>('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  /** Every context in use, so the filter row reflects reality rather than a guess. */
  const setTabs = useMemo(() => {
    const used = events.map((e) => e.calendarSet).filter((s): s is string => Boolean(s));
    const names = [...new Set([...used, ...DEFAULT_SETS])];
    return [{ value: 'all', label: 'Everything' }, ...names.map((n) => ({ value: n, label: n }))];
  }, [events]);
  // The next project may not have the one that was chosen in the last.
  const activeSet = setTabs.some(({ value }) => value === chosenSet) ? chosenSet : 'all';
  const planned = events.length > 0;
  // Without the buttons nobody could tell that one of them is still chosen.
  useEffect(() => {
    if (!planned) setActiveSet('all');
  }, [planned]);
  // Opened at one plan, by the search or from Today, it shows that one whatever
  // was chosen last.
  useEffect(() => {
    if (!found) return;
    setActiveSet('all');
    setExpanded(found);
  }, [found]);

  const days = useMemo(() => {
    const upcoming = events
      .filter((e) => onCalendar(e, now))
      .filter((e) => activeSet === 'all' || e.calendarSet === activeSet)
      .sort((a, b) => a.startsAt - b.startsAt);

    const byDay = new Map<string, EventItem[]>();
    for (const event of upcoming) {
      const day = relativeDay(event.startsAt);
      byDay.set(day, [...(byDay.get(day) ?? []), event]);
    }
    return [...byDay];
  }, [events, now, activeSet]);

  const text = draft.trim();
  // A gap tapped on Today comes with its time. Half a plan typed for it keeps
  // that time, whichever page one looks at before finishing it.
  const [gap, setGap] = useState(0);
  useEffect(() => {
    if (suggestStart) setGap(Number(suggestStart));
    else if (!text) setGap(0);
  }, [suggestStart, text]);
  const start = Number(suggestStart) || gap;
  const tapped = start > now ? start : null;
  const plan = useMemo(() => {
    if (!text) return null;
    const read = readPlan(text, now);
    // Without a day or an hour it can rely on, it asks instead of booking today.
    if (read || tapped === null) return read;
    return { title: text, startsAt: tapped, endsAt: tapped + HOUR, allDay: false, location: null };
  }, [text, now, tapped]);

  function addPlan() {
    if (!plan) return;
    upsert('events', newPlan({ ...plan, calendarSet: activeSet === 'all' ? null : activeSet }));
    setDraft('');
    if (suggestStart) router.setParams({ suggestStart: '' });
  }

  return (
    <TabScreen title="Calendar">
      <FindablePage>
        <Roof>
          <Field
            label={alone ? 'Add a plan' : 'Add a plan for all of you'}
            placeholder="dinner friday 8pm @ Trattoria"
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={addPlan}
            returnKeyType="done"
            maxLength={TEXT_LIMITS.events.title}
            hint={
              plan
                ? describePlan(plan)
                : tapped
                  ? `What are you doing ${relativeDay(tapped).toLowerCase()} at ${clockTime(tapped)}?`
                  : text
                    ? 'And when? Say it like “friday 8pm” or “24.12. 18:00”.'
                    : 'Type it the way you’d say it — English, Türkçe or Deutsch.'
            }
          />
        </Roof>

        <Body>
          {planned || !alone ? (
            <View style={{ gap: 14 }}>
              {planned ? <TextTabs tabs={setTabs} value={activeSet} onChange={setActiveSet} /> : null}

              {/* Keyed, so that times found for one project are not booked in another. */}
              {alone ? null : <FindATime key={projectId} />}
            </View>
          ) : null}

          {days.length === 0 ? (
            <Muted>
              {activeSet === 'all'
                ? 'Nothing planned yet.'
                : `Nothing planned under “${activeSet}”. A plan you add above while it is chosen goes here.`}
            </Muted>
          ) : (
            days.map(([day, plans]) => (
              <Section key={day} title={day} meta={shortDate(plans[0]!.startsAt)}>
                <Rows>
                  {plans.map((event) => (
                    <EventRow
                      key={event.id}
                      event={event}
                      expanded={expanded === event.id}
                      onToggle={() => setExpanded(expanded === event.id ? null : event.id)}
                    />
                  ))}
                </Rows>
              </Section>
            ))
          )}

          <CopyNotice kind="calendar" />
        </Body>
      </FindablePage>
    </TabScreen>
  );
}

/** What the hours need: "12:30 PM" where they are written like that, and "All day" everywhere. */
const TIME_WIDTH = Math.max(46, clockTime(new Date(2026, 0, 1, 12, 30).getTime()).length * 8.4);

function EventRow({
  event,
  expanded,
  onToggle,
}: {
  event: EventItem;
  expanded: boolean;
  onToggle: () => void;
}) {
  const store = useStore();
  const { fontScale } = useWindowDimensions();
  const color = memberColor(store, event.createdBy);

  // The hours stop growing at twice their size, and what they stand on with them.
  const timeScale = Math.min(2, Math.max(1, fontScale));
  const width = TIME_WIDTH * timeScale + 16;
  const height = 46 * timeScale;
  const tile = { minWidth: width, minHeight: height, backgroundColor: memberTint(color) };
  const beside = useRoomFor(120);

  return (
    <View>
      <Findable id={event.id} />
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [styles.event, pressed && pressedStyle]}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={styles.columns}>
          <View style={[styles.time, tile]}>
            <Text style={styles.timeStart} numberOfLines={1} maxFontSizeMultiplier={2}>
              {event.allDay ? 'All day' : clockTime(event.startsAt)}
            </Text>
            {event.allDay ? null : (
              <Text style={styles.timeEnd} numberOfLines={1} maxFontSizeMultiplier={2}>
                {clockTime(event.endsAt)}
              </Text>
            )}
          </View>

          <View style={[beside, { justifyContent: 'center', paddingRight: store.alone ? 0 : 40 }]}>
            <Text style={styles.eventTitle} numberOfLines={expanded ? undefined : 2}>
              {event.title}
            </Text>
            {event.location ? <Text style={styles.place}>{event.location}</Text> : null}
          </View>
        </View>

        {expanded && event.notes ? (
          <View style={styles.columns}>
            <View style={{ width }} />
            <Text style={[typography.body, beside]}>{event.notes}</Text>
          </View>
        ) : null}

        {store.alone ? null : (
          <View style={[styles.who, { height }]}>
            <Avatar name={memberName(store, event.createdBy)} color={color} />
          </View>
        )}
      </Pressable>

      {expanded ? (
        <View style={styles.columns}>
          <View style={{ width }} />
          <View style={[beside, styles.actions]}>
            <AttachedNotes eventId={event.id} />
            <Button
              label={store.alone ? 'Remove this plan' : 'Remove for everyone'}
              variant="ghost"
              danger
              small
              onPress={() =>
                askToDelete('Remove this plan?', event.title, () => store.remove('events', event.id), 'Remove')
              }
              icon={<TrashIcon size={17} color={colors.danger} />}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function AttachedNotes({ eventId }: { eventId: string }) {
  const router = useRouter();
  const notes = useRecords<NoteItem>('notes').filter((note) => note.linkedEventId === eventId);

  return notes.map((note) => (
    <Button
      key={note.id}
      label={note.title || 'Untitled'}
      variant="ghost"
      small
      onPress={() => router.push(`/note/${note.id}`)}
      icon={<FileTextIcon size={17} color={colors.accentText} />}
    />
  ));
}

/**
 * "When can we all do this?" — Fantastical's Openings, read inward.
 *
 * Closed it is a single button; open it is a card with two segmented controls,
 * and below it a list of proposed times.
 */
function FindATime() {
  const { members, user, upsert } = useStore();
  const events = usePlans();
  const blocks = useRecords<BusyBlock>('busyBlocks');
  const { shared, elsewhere } = useBusyTimes();

  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState<'30' | '60' | '90' | '120'>('60');
  const [when, setWhen] = useState<'evenings' | 'daytime'>('evenings');
  const [slots, setSlots] = useState<Interval[] | null>(null);
  const [title, setTitle] = useState('');

  function search() {
    const from = Date.now();
    const evenings = when === 'evenings';
    const everyone = members.map((member) => member.id);
    // A plan in the project takes up everybody's time.
    const planned = events
      .filter((event) => !event.allDay)
      .flatMap(({ startsAt, endsAt }) => everyone.map((ownerId) => ({ ownerId, startsAt, endsAt })));

    setSlots(
      findFreeSlots([...shared, ...elsewhere, ...planned], everyone, {
        from,
        to: from + 21 * 24 * HOUR,
        durationMinutes: Number(duration),
        utcOffsetMinutes: deviceOffset,
        dayStartMinutes: evenings ? 18 * 60 : 9 * 60,
        dayEndMinutes: evenings ? 22 * 60 : 21 * 60,
        granularityMinutes: 60,
        maxResults: 8,
        maxPerDay: 2,
      }),
    );
  }

  function book(slot: Interval) {
    upsert(
      'events',
      newPlan({ title: title.trim() || 'Together', startsAt: slot.startsAt, endsAt: slot.endsAt }),
    );
    setSlots(null);
    setTitle('');
    setOpen(false);
  }

  if (!open) {
    return (
      <Button
        label="Find a time for us"
        variant="secondary"
        block
        onPress={() => setOpen(true)}
        icon={<UsersIcon size={20} color={colors.onAccentSoft} />}
      />
    );
  }

  const silent = members
    .filter((member) => !blocks.some((block) => block.ownerId === member.id))
    .map((member) => (member.id === user.id ? 'You' : member.name))
    .sort((a, b) => Number(b === 'You') - Number(a === 'You'));

  return (
    <>
      <Card style={{ gap: 14 }}>
        <View style={{ gap: 6 }}>
          <Row gap={spacing.md}>
            <Text style={[typography.subheading, { flex: 1 }]}>Find a time for us</Text>
            <Button
              label="Close"
              variant="ghost"
              small
              onPress={() => setOpen(false)}
              style={{ marginVertical: -8 }}
            />
          </Row>
          <Muted>Suggests when all of you are free in the next three weeks.</Muted>
        </View>

        <View style={{ gap: 7 }}>
          <Text style={typography.label}>How long</Text>
          <Seg
            options={[
              { value: '30', label: '30m' },
              { value: '60', label: '1h' },
              { value: '90', label: '1.5h' },
              { value: '120', label: '2h' },
            ]}
            value={duration}
            onChange={setDuration}
          />
        </View>
        <View style={{ gap: 7 }}>
          <Text style={typography.label}>When</Text>
          <Seg
            options={[
              { value: 'evenings', label: 'Evenings' },
              { value: 'daytime', label: 'Daytime' },
            ]}
            value={when}
            onChange={setWhen}
          />
        </View>

        <Button
          label="Search"
          block
          onPress={search}
          icon={<SearchIcon size={20} color={colors.onAccent} />}
        />

        {silent.length > 0 ? (
          <Muted>
            {nameList(silent)} {silent.length === 1 && silent[0] !== 'You' ? 'has' : 'have'} not shared
            a calendar, so for them only the plans in this project count. It is under Settings → Your
            calendar.
          </Muted>
        ) : null}
      </Card>

      {slots === null ? null : slots.length === 0 ? (
        <Muted>There is no time in the next three weeks when all of you are free.</Muted>
      ) : (
        <View style={{ gap: 10 }}>
          <Field
            placeholder="What is it? (optional)"
            value={title}
            onChangeText={setTitle}
            maxLength={TEXT_LIMITS.events.title}
          />
          <Rows>
            {slots.map((slot) => (
              <Pressable
                key={slot.startsAt}
                onPress={() => book(slot)}
                style={({ pressed }) => [styles.slotRow, pressed && pressedStyle]}
                accessibilityRole="button"
              >
                <Text style={styles.eventTitle}>{relativeDay(slot.startsAt)}</Text>
                <Text style={styles.slotHours}>
                  {clockTime(slot.startsAt)}–{clockTime(slot.endsAt)}
                </Text>
              </Pressable>
            ))}
          </Rows>
          <Muted>Tap one to plan it.</Muted>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  event: { paddingVertical: 9, gap: 4 },
  // Stretched, so that a short title stands in the middle of the height of its time.
  columns: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'stretch', columnGap: 12, rowGap: 4 },
  time: {
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  timeStart: { fontFamily: fonts.bold, fontSize: 14.5, lineHeight: 18, color: colors.text },
  timeEnd: { fontFamily: fonts.body, fontSize: 13, lineHeight: 16, color: colors.text, opacity: 0.85 },
  eventTitle: { fontFamily: fonts.semi, fontSize: 16.5, lineHeight: 21, color: colors.text },
  place: { ...typography.small, fontSize: 14, lineHeight: 19 },
  // Level with the time, even where the words are below it. They leave it 40 at the right.
  who: { position: 'absolute', top: 9, right: 0, justifyContent: 'center' },
  actions: { alignItems: 'flex-start', gap: 12, paddingTop: 4, paddingBottom: 14 },
  slotRow: { ...rowStyle, flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 0 },
  slotHours: { fontFamily: fonts.semi, fontSize: 15.5, lineHeight: 20, color: colors.accentText },
});
