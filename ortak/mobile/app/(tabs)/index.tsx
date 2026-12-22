/**
 * The screen the app opens on: what is happening today, what is outstanding,
 * and one box that can create almost anything.
 */

import { useMemo, useRef, useState } from 'react';
import { RefreshControl, Text, View, type ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { deviceOffset } from '../../../shared/src/localTime.js';
import { bucketTasks } from '../../../shared/src/planning.js';
import { isShared, type Project } from '../../../shared/src/projects.js';
import { liveShoppingItems } from '../../../shared/src/shopping.js';
import { buildDayTimeline } from '../../../shared/src/timeline.js';
import type { EventItem, ShoppingItem, TaskItem } from '../../../shared/src/types.js';
import { useBusyTimes } from '../../src/calendar/useBusyTimes.js';
import { NextStep, ProjectNotices } from '../../src/projects/Notices.js';
import { ProjectPill, TabScreen } from '../../src/projects/ProjectPill.js';
import { count, describePlan, nameList } from '../../src/projects/words.js';
import { newPlan, newTodo, readPlan, ticked } from '../../src/store/create.js';
import { memberColor, plansOf, projects, usePlans, useRecords, useStore } from '../../src/store/useStore.js';
import {
  Avatars,
  Body,
  Button,
  Card,
  Field,
  IconButton,
  Late,
  Muted,
  Page,
  Roof,
  Row,
  Rows,
  Section,
  TickBox,
  rowStyle,
  useRoomFor,
} from '../../src/ui/components.js';
import { CalendarIcon, CheckIcon, SearchIcon, SettingsIcon } from '../../src/ui/icons.js';
import { Timeline } from '../../src/ui/Timeline.js';
import { colors, dueHour, relativeDay, spacing, typography } from '../../src/ui/theme.js';
import { useNow } from '../../src/util/useNow.js';

const TODOS_SHOWN = 5;

export default function TodayScreen() {
  const router = useRouter();
  const store = useStore();
  const now = useNow();
  const titleOfTodo = useRoomFor(100);
  const page = useRef<ScrollView>(null);
  const [refreshing, setRefreshing] = useState(false);

  const events = usePlans();
  const tasks = useRecords<TaskItem>('tasks');
  const shopping = useRecords<ShoppingItem>('shoppingItems');
  const { shared, elsewhere } = useBusyTimes();

  /** Local midnight, so the timeline covers the day the user is actually in. */
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const dayEnd = new Date(now).setHours(24, 0, 0, 0);

  const timeline = useMemo(
    () =>
      buildDayTimeline(
        [
          ...events.map((event) => ({ ...event, color: memberColor(store, event.createdBy) })),
          ...elsewhere.map((plan) => ({ ...plan, elsewhere: plan.projectId })),
        ],
        shared,
        { dayStart, dayEnd, now },
      ),
    [events, store.members, shared, elsewhere, dayStart, dayEnd, now],
  );
  const names = useMemo(
    () => Object.fromEntries([...store.members, ...store.projects].map(({ id, name }) => [id, name])),
    [store.members, store.projects],
  );
  const inks = useMemo(
    () => Object.fromEntries(store.members.map(({ id, color }) => [id, color])),
    [store.members],
  );

  const next = useMemo(
    () =>
      events
        .filter((event) => event.startsAt >= dayEnd)
        .reduce<EventItem | null>((first, event) => (first && first.startsAt <= event.startsAt ? first : event), null),
    [events, dayEnd],
  );

  // Things-style buckets: what is due first, with anything overdue kept in view
  // rather than filed away, then whatever can be picked up at any time.
  const buckets = useMemo(
    () => bucketTasks(tasks, { now, utcOffsetMinutes: deviceOffset }),
    [tasks, now],
  );
  const open = [...buckets.today, ...buckets.anytime];
  const toBuy = liveShoppingItems(shopping).filter((item) => !item.checked).length;

  const others = store.projects.filter((project) => project.id !== store.project.id);
  const around = store.link.presence.filter((entry) => entry.userId !== store.user.id);
  const firstName = store.userName.split(' ')[0];

  async function refresh() {
    setRefreshing(true);
    await projects.syncAll();
    setRefreshing(false);
  }

  return (
    <TabScreen>
      <Page
        ref={page}
        refreshControl={
          store.projects.some(isShared) ? (
            <RefreshControl
              refreshing={refreshing}
              tintColor={colors.onRoofMuted}
              onRefresh={() => void refresh()}
            />
          ) : undefined
        }
      >
        <Roof>
          <Row style={{ justifyContent: 'space-between' }}>
            <ProjectPill />
            {/* The pictures end where everything below them does. */}
            <Row gap={2} style={{ marginRight: -10 }}>
              <IconButton
                label="Search"
                icon={<SearchIcon size={23} color={colors.onRoof} strokeWidth={2.1} />}
                onPress={() => router.push('/search')}
              />
              <IconButton
                label="Settings"
                icon={<SettingsIcon size={23} color={colors.onRoof} strokeWidth={2.1} />}
                onPress={() => router.push('/settings')}
              />
            </Row>
          </Row>

          <View>
            <Text style={typography.title} maxFontSizeMultiplier={1.6}>
              {firstName ? `Hi ${firstName}` : 'Today'}
            </Text>
            <Text style={[typography.body, { color: colors.onRoofMuted }]}>
              {new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            </Text>
          </View>

          <ProjectNotices />

          {around.length > 0 ? (
            <Row gap={10}>
              <Avatars
                members={around.map(({ userId, name }) => ({
                  id: userId,
                  name,
                  color: memberColor(store, userId),
                }))}
                ground={colors.roof}
              />
              <Text style={[typography.label, { flex: 1, fontSize: 15, lineHeight: 20, color: colors.onRoof }]}>
                {nameList(around.map((entry) => entry.name))} {around.length === 1 ? 'is' : 'are'}{' '}
                {around[0]!.context === 'shopping' ? 'shopping right now' : `in ${around[0]!.context}`}
              </Text>
            </Row>
          ) : null}

          <QuickAdd now={now} />
        </Roof>

        <Body>
          <Section
            title="Your day"
            action={{ label: 'Calendar', onPress: () => router.push('/(tabs)/calendar') }}
          >
            <Timeline
              timeline={timeline}
              memberColors={inks}
              memberNames={names}
              onPressEvent={(id) => router.push({ pathname: '/(tabs)/calendar', params: { found: id } })}
              onPressGap={(block) =>
                router.push({
                  pathname: '/(tabs)/calendar',
                  params: { suggestStart: String(block.startsAt) },
                })
              }
            />
            {next ? <Muted>Next: {describePlan(next)}</Muted> : null}
          </Section>

          <Section
            title={buckets.overdue.length > 0 ? `To do · ${buckets.overdue.length} overdue` : 'To do'}
            action={{
              label: 'All lists',
              onPress: () => router.push({ pathname: '/(tabs)/lists', params: { half: 'todo' } }),
            }}
          >
            {open.length === 0 ? (
              <Muted>Nothing to do. Whatever you add above without a date ends up here.</Muted>
            ) : (
              <Rows>
                {open.slice(0, TODOS_SHOWN).map((task) => (
                  <View key={task.id} style={rowStyle}>
                    <TickBox
                      label={task.title}
                      checked={false}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        store.upsert('tasks', ticked(task, store.user.id));
                      }}
                    />
                    <Row gap={spacing.md} style={{ flex: 1, flexWrap: 'wrap', rowGap: 3 }}>
                      <Text style={[typography.body, titleOfTodo]} numberOfLines={2}>
                        {task.title}
                      </Text>
                      {task.dueAt ? <Due at={task.dueAt} late={task.dueAt < dayStart} /> : null}
                    </Row>
                  </View>
                ))}
              </Rows>
            )}
            {open.length > TODOS_SHOWN ? <Muted>And {open.length - TODOS_SHOWN} more.</Muted> : null}
          </Section>

          {toBuy > 0 ? (
            <Section
              title="Shopping"
              action={{
                label: 'Open list',
                onPress: () => router.push({ pathname: '/(tabs)/lists', params: { half: 'shopping' } }),
              }}
            >
              <Card onPress={() => router.push({ pathname: '/(tabs)/lists', params: { half: 'shopping' } })}>
                <Text style={typography.body}>{count(toBuy, 'item')} still to get</Text>
              </Card>
            </Section>
          ) : null}

          {others.length > 0 ? (
            <Section
              title="Elsewhere"
              action={{ label: 'All projects', onPress: () => router.push('/projects') }}
            >
              {others.map((project) => (
                <Card
                  key={project.id}
                  onPress={() => {
                    projects.activate(project.id);
                    page.current?.scrollTo({ y: 0, animated: false });
                  }}
                  style={{ gap: 2 }}
                >
                  <Text style={typography.subheading}>{project.name}</Text>
                  <Muted>{glance(project, now)}</Muted>
                </Card>
              ))}
            </Section>
          ) : null}

          <NextStep />

          <Button
            label="Save something from another app"
            variant="secondary"
            onPress={() => router.push('/capture')}
          />
        </Body>
      </Page>
    </TabScreen>
  );
}

/** When a to-do is due, at the end of its row, or below its title where large text leaves no room. */
function Due({ at, late }: { at: number; late: boolean }) {
  const hour = dueHour(at);
  return (
    <View style={{ alignItems: 'flex-end', gap: 2 }}>
      {late ? <Late>{relativeDay(at)}</Late> : <Text style={typography.tiny}>{relativeDay(at)}</Text>}
      {hour ? <Text style={typography.tiny}>{hour}</Text> : null}
    </View>
  );
}

/** What there is today in a project that is not on screen. */
function glance(project: Project, now: number): string {
  const from = new Date(now).setHours(0, 0, 0, 0);
  const to = new Date(from).setHours(24);
  const plans = plansOf(project.entities).filter((event) => event.startsAt < to && event.endsAt > from).length;
  const due = bucketTasks(Object.values(project.entities.tasks) as unknown as TaskItem[], {
    now,
    utcOffsetMinutes: deviceOffset,
  }).today.length;

  const parts = [plans > 0 && count(plans, 'plan'), due > 0 && count(due, 'to-do')].filter(Boolean);
  return parts.length > 0 ? `${parts.join(' and ')} today` : 'Nothing for today';
}

/** One box: something with a date in it becomes a plan, anything else a to-do. */
function QuickAdd({ now }: { now: number }) {
  const upsert = useStore((state) => state.upsert);
  const project = useStore((state) => state.project);
  const forEveryone = useStore((state) => !state.alone && !state.link.shutOut);
  const [draft, setDraft] = useState('');
  const [added, setAdded] = useState<{ projectId: string; text: string } | null>(null);

  const text = draft.trim();
  const plan = useMemo(() => (text ? readPlan(text, now) : null), [text, now]);

  function add() {
    if (!text) return;
    if (plan) {
      upsert('events', newPlan(plan));
      setAdded({ projectId: project.id, text: `Added: ${describePlan(plan)}` });
    } else {
      upsert('tasks', newTodo(text));
      setAdded({ projectId: project.id, text: `Added to ${forEveryone ? 'the' : 'your'} to-dos` });
    }
    setDraft('');
  }

  const hint = plan
    ? describePlan(plan)
    : text
      ? 'Will be added as a to-do'
      : added?.projectId === project.id
        ? added.text
        : forEveryone
          ? undefined
          : 'With a date it goes in the calendar, without one on your to-do list.';

  const HintIcon = plan ? CalendarIcon : CheckIcon;

  return (
    <Field
      label={forEveryone ? `Shared with everyone in ${project.name}` : undefined}
      placeholder="“dentist friday 9am” or “buy stamps”"
      accessibilityLabel="Add a plan or a to-do"
      value={draft}
      onChangeText={setDraft}
      onSubmitEditing={add}
      returnKeyType="done"
      maxLength={TEXT_LIMITS.events.title}
      hint={hint}
      hintIcon={text ? <HintIcon size={17} color={colors.onRoofMuted} /> : undefined}
    />
  );
}
