/**
 * The calendar.
 *
 * Days are sections: a day heading with the date at the right, then one
 * hairline-separated row per plan. Each row is a grid — time, title and, when
 * there is more than one person, the avatar of whoever added it — so the times
 * form a column you can read straight down.
 */

import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { findFreeSlots, type Interval } from '../../../shared/src/availability.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { onCalendar } from '../../../shared/src/listed.js';
import { deviceOffset } from '../../../shared/src/localTime.js';
import type { BusyBlock, EventItem, NoteItem } from '../../../shared/src/types.js';
import { askForCalendar } from '../../src/calendar/deviceCalendar.js';
import { useBusyTimes } from '../../src/calendar/useBusyTimes.js';
import { useCopyTrouble } from '../../src/calendar/useDeviceCopies.js';
import { Offer } from '../../src/projects/Notices.js';
import { TabHeader } from '../../src/projects/ProjectPill.js';
import { describePlan, nameList } from '../../src/projects/words.js';
import { newPlan, readPlan } from '../../src/store/create.js';
import { memberColor, memberName, usePlans, useRecords, useStore } from '../../src/store/useStore.js';
import {
  Button,
  Card,
  Field,
  Kicker,
  MemberSquare,
  Muted,
  NoticeCard,
  Row,
  Rule,
  Seg,
  TextTabs,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { FileTextIcon, SearchIcon, TrashIcon, UsersIcon } from '../../src/ui/icons.js';
import {
  colors,
  clockTime,
  fonts,
  relativeDay,
  rules,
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
  // A gap tapped on Today comes with its time.
  const tapped = Number(suggestStart) > now ? Number(suggestStart) : null;
  const plan = useMemo(() => {
    if (!text) return null;
    const startsAt = tapped ?? new Date(now).setMinutes(60, 0, 0);
    return (
      readPlan(text, now) ?? { title: text, startsAt, endsAt: startsAt + HOUR, allDay: false, location: null }
    );
  }, [text, now, tapped]);

  function addPlan() {
    if (!plan) return;
    upsert('events', newPlan({ ...plan, calendarSet: activeSet === 'all' ? null : activeSet }));
    setDraft('');
    if (suggestStart) router.setParams({ suggestStart: '' });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'left', 'right']}>
      <TabHeader title="Calendar" />

      <FindablePage
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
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
                : 'Type it the way you’d say it — English, Türkçe or Deutsch.'
          }
          containerStyle={{ marginBottom: 0 }}
        />

        {planned ? <TextTabs tabs={setTabs} value={activeSet} onChange={setActiveSet} /> : null}

        {/* Keyed, so that times found for one project are not booked in another. */}
        {alone ? null : <FindATime key={projectId} />}

        {days.length === 0 ? (
          <Text style={[typography.small, { marginTop: spacing.xl }]}>
            {activeSet === 'all'
              ? 'Nothing planned yet.'
              : `Nothing planned under “${activeSet}”. A plan you add above while it is chosen goes here.`}
          </Text>
        ) : (
          days.map(([day, plans]) => (
            <View key={day} style={{ marginTop: spacing.xl }}>
              <View style={styles.dayHead}>
                <Kicker>{day}</Kicker>
                <Text style={typography.tiny}>{shortDate(plans[0]!.startsAt)}</Text>
              </View>
              <Rule />
              {plans.map((event) => (
                <EventRow
                  key={event.id}
                  event={event}
                  expanded={expanded === event.id}
                  onToggle={() => setExpanded(expanded === event.id ? null : event.id)}
                />
              ))}
            </View>
          ))
        )}

        <InThePhonesCalendar />
      </FindablePage>
    </SafeAreaView>
  );
}

/** Offers to copy plans into the calendar app, and says so when that fails. */
function InThePhonesCalendar() {
  const router = useRouter();
  const trouble = useCopyTrouble('calendar');
  const chosen = useStore((s) => s.project.phone.settings.calendarId !== null);

  async function choose() {
    if (await askForCalendar()) router.push('/settings/calendar');
  }

  if (trouble) {
    const [what, label, act] = {
      permission: [
        'Hane may not use your calendar any more, so new plans are not copied into it.',
        'Open Settings',
        () => void Linking.openSettings(),
      ],
      gone: [
        'The calendar that your plans were copied into is gone.',
        'Choose another',
        () => void choose(),
      ],
      failed: [
        'Some plans could not be copied into your calendar. Hane tries again when you next open it.',
        'Choose another calendar',
        () => void choose(),
      ],
    }[trouble] as [string, string, () => void];

    return (
      <NoticeCard kicker="Your phone’s calendar" style={{ marginTop: spacing.xl }}>
        <Text style={typography.body}>{what}</Text>
        <Button label={label} variant="secondary" onPress={act} style={{ marginTop: spacing.sm }} />
      </NoticeCard>
    );
  }

  if (chosen) return null;
  return (
    <Offer
      hint="calendar"
      title="See these in your phone’s calendar too"
      body="Hane can copy your plans into Apple Calendar, Google or Outlook, whichever you use, and keep them up to date there."
    >
      <Button label="Choose a calendar" variant="secondary" block onPress={() => void choose()} />
    </Offer>
  );
}

const TIME_WIDTH = 74;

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

  return (
    <View style={styles.eventRow}>
      <Findable id={event.id} />
      <Pressable
        onPress={onToggle}
        style={styles.event}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={{ minWidth: TIME_WIDTH }}>
          <Text style={styles.timeStart} numberOfLines={1} maxFontSizeMultiplier={2}>
            {event.allDay ? 'All day' : clockTime(event.startsAt)}
          </Text>
          {event.allDay ? null : (
            <Text style={typography.tiny} numberOfLines={1} maxFontSizeMultiplier={2}>
              {clockTime(event.endsAt)}
            </Text>
          )}
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={styles.eventTitle} numberOfLines={expanded ? undefined : 1}>
            {event.title}
          </Text>
          {event.location ? <Text style={typography.tiny}>{event.location}</Text> : null}
          {expanded && event.notes ? (
            <Text style={[typography.body, { marginTop: spacing.sm }]}>{event.notes}</Text>
          ) : null}
        </View>

        {store.alone ? null : (
          <MemberSquare
            name={memberName(store, event.createdBy)}
            color={memberColor(store, event.createdBy)}
            size={20}
          />
        )}
      </Pressable>

      {expanded ? (
        <View style={{ marginTop: spacing.sm, marginLeft: TIME_WIDTH + spacing.md, alignItems: 'flex-start' }}>
          <AttachedNotes eventId={event.id} />
          <Button
            label={store.alone ? 'Remove this plan' : 'Remove for everyone'}
            variant="ghost"
            onPress={() =>
              askToDelete('Remove this plan?', event.title, () => store.remove('events', event.id), 'Remove')
            }
            icon={<TrashIcon size={13} color={colors.accent700} />}
            style={{ minHeight: 32 }}
          />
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
      onPress={() => router.push(`/note/${note.id}`)}
      icon={<FileTextIcon size={13} color={colors.accent700} />}
      style={{ minHeight: 32 }}
    />
  ));
}

/**
 * "When can we all do this?" — Fantastical's Openings, read inward.
 *
 * Closed it is a single secondary button; open it is a panel with two segmented
 * controls and a ruled list of proposed times.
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
        icon={<UsersIcon size={16} color={colors.text} />}
        style={{ marginTop: spacing.lg }}
      />
    );
  }

  const silent = members
    .filter((member) => !blocks.some((block) => block.ownerId === member.id))
    .map((member) => (member.id === user.id ? 'You' : member.name))
    .sort((a, b) => Number(b === 'You') - Number(a === 'You'));

  return (
    <Card style={{ marginTop: spacing.lg, gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={typography.subheading}>Find a time for us</Text>
        <Button label="Close" variant="ghost" onPress={() => setOpen(false)} style={{ minHeight: 32 }} />
      </Row>

      <Text style={typography.small}>Suggests when all of you are free in the next three weeks.</Text>

      <Row gap={spacing.md} style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <View style={{ gap: 4 }}>
          <Text style={typography.tiny}>How long</Text>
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
        <View style={{ gap: 4 }}>
          <Text style={typography.tiny}>When</Text>
          <Seg
            options={[
              { value: 'evenings', label: 'Evenings' },
              { value: 'daytime', label: 'Daytime' },
            ]}
            value={when}
            onChange={setWhen}
          />
        </View>
      </Row>

      <Button label="Search" block onPress={search} icon={<SearchIcon size={14} color={colors.onAccent} />} />

      {silent.length > 0 ? (
        <Muted>
          {nameList(silent)} {silent.length === 1 && silent[0] !== 'You' ? 'has' : 'have'} not shared
          a calendar, so only plans in Hane count there. It is under Settings → Your calendar.
        </Muted>
      ) : null}

      {slots === null ? null : slots.length === 0 ? (
        <Text style={typography.small}>There is no time in the next three weeks when all of you are free.</Text>
      ) : (
        <View>
          <Field
            placeholder="What is it? (optional)"
            value={title}
            onChangeText={setTitle}
            maxLength={TEXT_LIMITS.events.title}
          />
          {slots.map((slot) => (
            <Pressable
              key={slot.startsAt}
              onPress={() => book(slot)}
              style={styles.slotRow}
              accessibilityRole="button"
            >
              <Text style={{ fontFamily: fonts.headingSemi, fontSize: 14, color: colors.text }}>
                {relativeDay(slot.startsAt)}
              </Text>
              <Text style={typography.small}>
                {clockTime(slot.startsAt)}–{clockTime(slot.endsAt)}
              </Text>
            </Pressable>
          ))}
          <Muted>Tap one to plan it.</Muted>
        </View>
      )}
    </Card>
  );
}

const styles = {
  dayHead: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'baseline' as const,
    paddingBottom: 6,
  },
  eventRow: {
    paddingVertical: spacing.md,
    borderBottomWidth: rules.row,
    borderBottomColor: colors.dividerSoft,
  },
  event: { flexDirection: 'row' as const, gap: spacing.md },
  timeStart: {
    fontFamily: fonts.headingSemi,
    fontSize: 13,
    lineHeight: 17,
    color: colors.text,
  },
  eventTitle: {
    fontFamily: fonts.headingSemi,
    fontSize: 15,
    lineHeight: 20,
    color: colors.text,
  },
  slotRow: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
    alignItems: 'center' as const,
    gap: spacing.md,
    paddingVertical: 10,
    borderTopWidth: rules.row,
    borderTopColor: colors.dividerSoft,
  },
};
