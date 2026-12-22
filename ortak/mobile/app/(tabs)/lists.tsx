/**
 * To-dos, chores and the shopping list.
 *
 * Three lists behind one segmented control. Inside To do, the Things-style
 * buckets are a row of chips with a small count. Every item is a row with a
 * round tick at the left; ticking one draws a rule through the title rather
 * than fading it out. Chores live in `src/chores/ChoresList.tsx`.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { deviceOffset } from '../../../shared/src/localTime.js';
import { amountText, parseAmountToCents, formatCents } from '../../../shared/src/money.js';
import {
  bucketFor,
  bucketTasks,
  bucketCounts,
  groupUpcomingByDay,
  type Bucket,
} from '../../../shared/src/planning.js';
import { closeShoppingRun, liveShoppingItems, shoppingSuggestions } from '../../../shared/src/shopping.js';
import { dueOn } from '../../../shared/src/todos.js';
import type { ShoppingItem, TaskItem } from '../../../shared/src/types.js';
import { CopyNotice } from '../../src/calendar/CopyNotice.js';
import { ChoresList } from '../../src/chores/ChoresList.js';
import { TabHeader } from '../../src/projects/ProjectPill.js';
import { count, nameList } from '../../src/projects/words.js';
import { newTodo, readTodo, ticked } from '../../src/store/create.js';
import { announcePresence } from '../../src/store/live.js';
import { memberName, memberColor, projects, useRecords, useStore } from '../../src/store/useStore.js';
import { askToDelete } from '../../src/util/askToDelete.js';
import { newId } from '../../src/util/id.js';
import { useNow } from '../../src/util/useNow.js';
import {
  Avatars,
  Button,
  Card,
  Field,
  Kicker,
  Muted,
  NoticeCard,
  Row,
  Rule,
  Seg,
  Tag,
  TextTabs,
  TickBox,
  onceHere,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { ArrowRightIcon, TrashIcon } from '../../src/ui/icons.js';
import {
  colors,
  dueInText,
  fonts,
  relativeDay,
  relativeDayInText,
  rules,
  spacing,
  typography,
} from '../../src/ui/theme.js';

const HALVES = [
  { value: 'todo' as const, label: 'To do' },
  { value: 'chores' as const, label: 'Chores' },
  { value: 'shopping' as const, label: 'Shopping' },
];

export default function ListsScreen() {
  // In the address, so that `ortak://lists?half=chores` opens straight on a
  // segment: for a Shortcut, a link in a note, or the cards on Today.
  const params = useLocalSearchParams<{ half?: string }>();
  const half = HALVES.find(({ value }) => value === params.half)?.value ?? 'todo';
  const router = useRouter();
  const projectId = useStore((s) => s.project.id);

  // Tell the others we're shopping, and keep saying so while we are.
  useFocusEffect(
    useCallback(() => {
      if (half !== 'shopping') return undefined;
      announcePresence(projectId, 'shopping');
      const timer = setInterval(() => announcePresence(projectId, 'shopping'), 30_000);
      return () => {
        clearInterval(timer);
        announcePresence(projectId, '');
      };
    }, [half, projectId]),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'left', 'right']}>
      <TabHeader title="Lists" />
      <FindablePage
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Seg options={HALVES} value={half} onChange={(value) => router.setParams({ half: value })} />
        {half === 'todo' ? <TodoList /> : half === 'chores' ? <ChoresList /> : <ShoppingList />}
      </FindablePage>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// To do
// ---------------------------------------------------------------------------

const EMPTY_COPY: Record<Bucket, string> = {
  today: 'Nothing due today. Enjoy it.',
  upcoming: 'Nothing scheduled ahead.',
  anytime: 'Nothing waiting to be picked up.',
  someday: 'Nothing parked for later.',
  logbook: 'Nothing finished yet.',
};

/** Local midnight `days` from now. */
function startOfDayIn(days: number, now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

function TodoList() {
  const upsert = useStore((s) => s.upsert);
  const userId = useStore((s) => s.user.id);
  const tasks = useRecords<TaskItem>('tasks');
  const now = useNow();
  const [draft, setDraft] = useState('');
  /** Where the last one went. Worth saying if that is not the list on screen. */
  const [addedTo, setAddedTo] = useState<Bucket | null>(null);
  // In the address as well, so that a search result can open on its list.
  const params = useLocalSearchParams<{ view?: string }>();
  const router = useRouter();

  const buckets = useMemo(() => bucketTasks(tasks, { now, utcOffsetMinutes: deviceOffset }), [tasks, now]);
  const counts = bucketCounts(buckets);
  const upcomingDays = useMemo(
    () => groupUpcomingByDay(buckets.upcoming, { now, utcOffsetMinutes: deviceOffset }),
    [buckets.upcoming, now],
  );

  const text = draft.trim();
  const dated = useMemo(() => (text ? readTodo(text, now) : null), [text, now]);

  function add() {
    if (!text) return;
    const todo = newTodo(text, dated ?? {});
    upsert('tasks', todo);
    setDraft('');
    setAddedTo(bucketFor({ title: text, done: false, ...todo }, { now, utcOffsetMinutes: deviceOffset }));
  }

  function toggle(task: TaskItem) {
    void Haptics.selectionAsync();
    upsert('tasks', ticked(task, userId));
  }

  function defer(task: TaskItem, days: number | null) {
    upsert('tasks', { ...task, deferAt: days === null ? null : startOfDayIn(days, now) });
  }

  function schedule(task: TaskItem, days: number | null) {
    const dueAt = days === null ? null : dueOn(startOfDayIn(days, now), deviceOffset, task.dueAt);
    upsert('tasks', { ...task, dueAt });
  }

  const bucketTabs = [
    { value: 'today' as const, label: 'Today', count: counts.today },
    { value: 'upcoming' as const, label: 'Upcoming', count: counts.upcoming },
    { value: 'anytime' as const, label: 'Anytime', count: counts.anytime },
    { value: 'someday' as const, label: 'Someday', count: counts.someday },
    { value: 'logbook' as const, label: 'Logbook', count: 0 },
  ];

  // Until somebody chooses: today, unless there is only something elsewhere.
  const view =
    bucketTabs.find(({ value }) => value === params.view)?.value ??
    (counts.today === 0 && counts.anytime > 0 ? 'anytime' : 'today');

  const visible = buckets[view];
  const wentElsewhere = addedTo !== view && bucketTabs.find(({ value }) => value === addedTo);

  return (
    <View>
      <Field
        label="Add a to-do"
        placeholder="call the landlord tomorrow"
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={add}
        returnKeyType="done"
        maxLength={TEXT_LIMITS.tasks.title}
        hint={
          dated
            ? [`Due ${dueInText(dated.dueAt)}`, ...(dated.notes?.split('\n') ?? [])].join(' · ')
            : wentElsewhere && !text
              ? `Added. It is under ${wentElsewhere.label}.`
              : undefined
        }
        containerStyle={{ marginTop: spacing.lg, marginBottom: 0 }}
      />

      <TextTabs
        tabs={bucketTabs}
        value={view}
        onChange={(value) => {
          setAddedTo(null);
          router.setParams({ view: value });
        }}
      />

      {view === 'today' && counts.overdue > 0 ? (
        <NoticeCard kicker="Overdue" style={{ marginTop: spacing.lg }}>
          {`${count(counts.overdue, 'thing')} past ${counts.overdue === 1 ? 'its' : 'their'} date — still here rather than hidden.`}
        </NoticeCard>
      ) : null}

      {visible.length === 0 ? (
        <Text style={[typography.small, { marginTop: spacing.xl }]}>{EMPTY_COPY[view]}</Text>
      ) : view === 'upcoming' ? (
        upcomingDays.map((day) => (
          <View key={day.dayStart} style={{ marginTop: spacing.xl }}>
            <Kicker>{relativeDay(day.dayStart)}</Kicker>
            <Rule style={{ marginTop: 6 }} />
            {day.tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                now={now}
                onToggle={toggle}
                onDefer={defer}
                onSchedule={schedule}
              />
            ))}
          </View>
        ))
      ) : (
        <View style={{ marginTop: spacing.lg, borderTopWidth: rules.section, borderTopColor: colors.divider }}>
          {visible.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              now={now}
              onToggle={toggle}
              onDefer={defer}
              onSchedule={schedule}
            />
          ))}
        </View>
      )}

      <CopyNotice kind="reminders" />
    </View>
  );
}

function TaskRow({
  task,
  now,
  onToggle,
  onDefer,
  onSchedule,
}: {
  task: TaskItem;
  now: number;
  onToggle: (task: TaskItem) => void;
  onDefer: (task: TaskItem, days: number | null) => void;
  onSchedule: (task: TaskItem, days: number | null) => void;
}) {
  const store = useStore();
  const [open, setOpen] = useState(false);
  const overdue = !task.done && task.dueAt !== null && task.dueAt < startOfDayIn(0, now);
  const by = store.alone ? '' : memberName(store, task.done ? task.doneBy : task.createdBy);
  const remove = () => askToDelete('Delete this to-do?', task.title, () => store.remove('tasks', task.id));

  return (
    <View style={styles.itemRow}>
      <Findable id={task.id} onFound={() => setOpen(true)} />
      <TickBox label={task.title} checked={task.done} onPress={() => onToggle(task)} />

      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Pressable
          style={{ gap: 3 }}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((v) => !v)}
          onLongPress={remove}
        >
          {/* The strike is a 2px accent rule — the system's rule weight, not a
              text decoration, so it reads as the same mark used everywhere else. */}
          <View style={{ alignSelf: 'flex-start' }}>
            <Text style={[typography.body, task.done && { color: colors.textMuted }]}>{task.title}</Text>
            {task.done ? <View style={styles.strike} /> : null}
          </View>

          {task.dueAt || (task.deferAt && task.deferAt > now) || by || task.notes ? (
            <Row gap={10} style={{ flexWrap: 'wrap' }}>
              {task.dueAt ? (
                <Text
                  style={[
                    typography.tiny,
                    overdue && { color: colors.danger, fontFamily: fonts.headingSemi },
                  ]}
                >
                  due {dueInText(task.dueAt)}
                </Text>
              ) : null}
              {task.deferAt && task.deferAt > now ? (
                <Text style={typography.tiny}>starts {relativeDayInText(task.deferAt)}</Text>
              ) : null}
              {by ? (
                <Text style={typography.tiny}>
                  {task.done ? 'done by' : 'added by'} {by}
                </Text>
              ) : null}
              {task.notes && !open ? <Text style={typography.tiny}>tap for more</Text> : null}
            </Row>
          ) : null}
        </Pressable>

        {open && task.notes ? (
          <Text style={[typography.small, { marginTop: spacing.xs }]}>{task.notes}</Text>
        ) : null}

        {open && !task.done ? (
          <View style={{ marginTop: spacing.sm, gap: spacing.sm }}>
            <Text style={typography.tiny}>Due</Text>
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              <Tag label="Today" onPress={() => onSchedule(task, 0)} />
              <Tag label="Tomorrow" onPress={() => onSchedule(task, 1)} />
              <Tag label="Next week" onPress={() => onSchedule(task, 7)} />
              <Tag label="No date" onPress={() => onSchedule(task, null)} />
            </Row>

            <Text style={typography.tiny}>Start (hides it until then)</Text>
            <Row gap={6} style={{ flexWrap: 'wrap' }}>
              <Tag label="Tomorrow" onPress={() => onDefer(task, 1)} />
              <Tag label="Next week" onPress={() => onDefer(task, 7)} />
              <Tag label="Next month" onPress={() => onDefer(task, 30)} />
              <Tag label="Someday" onPress={() => onDefer(task, 120)} />
              <Tag label="Now" onPress={() => onDefer(task, null)} />
            </Row>
          </View>
        ) : null}

        {open ? (
          <Button
            label="Delete this to-do"
            variant="ghost"
            onPress={remove}
            icon={<TrashIcon size={13} color={colors.accent700} />}
            style={styles.remove}
          />
        ) : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Shopping
// ---------------------------------------------------------------------------

function ShoppingList() {
  const store = useStore();
  const everything = useRecords<ShoppingItem>('shoppingItems');
  const [draft, setDraft] = useState('');
  const [opened, setOpened] = useState<string | null>(null);

  const items = liveShoppingItems(everything);
  const todo = items.filter((i) => !i.checked).sort((a, b) => a.position - b.position);
  const got = items.filter((i) => i.checked).sort((a, b) => (b.checkedAt ?? 0) - (a.checkedAt ?? 0));
  const suggestions = useMemo(() => shoppingSuggestions(everything, 8), [everything]);

  const spent = got.reduce((sum, i) => sum + (i.priceCents ?? 0), 0);
  const currency = store.project.baseCurrency;
  const shoppers = store.link.presence.filter(
    (p) => p.userId !== store.user.id && p.context === 'shopping',
  );

  function add(name: string, category: string | null = null) {
    const trimmed = name.trim();
    if (!trimmed) return;

    const match = /^([\d.,]+\s*(?:kg|g|l|ml|x|adet|stück|stk|pcs)?)\s+(.*)$/i.exec(trimmed);
    store.upsert('shoppingItems', {
      id: newId('shop'),
      name: match ? match[2]!.trim() : trimmed,
      quantity: match ? match[1]!.trim() : null,
      category,
      store: null,
      checked: false,
      checkedBy: null,
      checkedAt: null,
      priceCents: null,
      note: null,
      position: Date.now(),
      runId: null,
    });
    setDraft('');
  }

  function toggle(item: ShoppingItem) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    store.upsert('shoppingItems', {
      ...item,
      checked: !item.checked,
      checkedBy: item.checked ? null : store.user.id,
      checkedAt: item.checked ? null : Date.now(),
    });
  }

  function remove(item: ShoppingItem) {
    askToDelete('Take this off the list?', item.name, () => store.remove('shoppingItems', item.id), 'Take off');
  }

  /** The price in a field that still has the keyboard, and so is in no record yet. */
  const typing = useRef<{ id: string; text: string } | null>(null);

  function savePrice(id: string, text: string): number | null {
    typing.current = null;
    const priceCents = parseAmountToCents(text, currency);
    // Unless somebody took it off the list in the meantime.
    if (everything.some((item) => item.id === id)) store.upsert('shoppingItems', { id, priceCents });
    return priceCents;
  }

  function finishRun() {
    const last = typing.current;
    const price = last && savePrice(last.id, last.text);
    const { rows, totalCents } = closeShoppingRun(
      everything,
      newId('run'),
      last && price ? { [last.id]: price } : {},
    );
    projects.edit(
      store.project.id,
      'shoppingItems',
      rows.map(({ id, runId }) => ({ id, runId })),
    );
    Alert.alert(
      'Shop finished',
      `${count(rows.length, 'item')} put away${totalCents > 0 ? ` · ${formatCents(totalCents, currency)}` : ''}.`,
    );
  }

  return (
    <View>
      {shoppers.length > 0 ? (
        <Card style={{ marginTop: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatars
            members={shoppers.map(({ userId, name }) => ({ id: userId, name, color: memberColor(store, userId) }))}
            size={20}
            ground={colors.surface}
          />
          <Text style={[typography.body, { flex: 1 }]}>
            {nameList(shoppers.map((s) => s.name))} {shoppers.length === 1 ? 'is' : 'are'} in the shop too
          </Text>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent }} />
        </Card>
      ) : null}

      <Field
        label="Add to the list"
        placeholder="2 kg tomatoes"
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={() => add(draft)}
        returnKeyType="done"
        maxLength={TEXT_LIMITS.shoppingItems.name}
        containerStyle={{ marginTop: spacing.lg, marginBottom: 0 }}
      />

      {suggestions.length > 0 ? (
        <View style={{ marginTop: spacing.md, gap: 6 }}>
          <Text style={typography.tiny}>Usual suspects</Text>
          <Row gap={6} style={{ flexWrap: 'wrap' }}>
            {suggestions.map((s) => (
              <Tag key={s.name} label={s.name} onPress={onceHere(() => add(s.name, s.category))} />
            ))}
          </Row>
        </View>
      ) : null}

      {items.length === 0 ? (
        <Text style={[typography.small, { marginTop: spacing.xl }]}>
          {store.alone
            ? 'The list is empty.'
            : 'The list is empty. What you add shows up on everybody’s phone straight away.'}
        </Text>
      ) : null}

      {todo.length > 0 ? (
        <View style={{ marginTop: spacing.lg, borderTopWidth: rules.section, borderTopColor: colors.divider }}>
          {todo.map((item) => {
            const by = store.alone ? '' : memberName(store, item.createdBy);
            const open = opened === item.id;
            return (
              <View key={item.id} style={styles.item}>
                <Findable id={item.id} />
                <Row gap={spacing.md}>
                  <TickBox label={item.name} checked={false} onPress={() => toggle(item)} hitSize={44} />
                  <Pressable
                    style={{ flex: 1, minWidth: 0, gap: 2 }}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    onPress={() => setOpened(open ? null : item.id)}
                    onLongPress={() => remove(item)}
                  >
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text style={[typography.body, { flexShrink: 1 }]}>{item.name}</Text>
                      {item.quantity ? <Text style={typography.small}>{item.quantity}</Text> : null}
                    </Row>
                    {by ? <Text style={typography.tiny}>added by {by}</Text> : null}
                  </Pressable>
                </Row>
                {open ? (
                  <Button
                    label="Take off the list"
                    variant="ghost"
                    onPress={() => remove(item)}
                    icon={<TrashIcon size={13} color={colors.accent700} />}
                    style={{ ...styles.remove, marginLeft: 44 + spacing.md }}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {got.length > 0 ? (
        <View style={{ marginTop: spacing.xl }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'baseline', paddingBottom: 6 }}>
            <Kicker>{`In the trolley (${got.length})`}</Kicker>
            {spent > 0 ? (
              <Text style={{ fontFamily: fonts.heading, fontSize: 13, color: colors.text }}>
                {formatCents(spent, currency)}
              </Text>
            ) : null}
          </Row>
          <Rule />

          {got.map((item) => {
            const by = store.alone ? '' : memberName(store, item.checkedBy);
            return (
              <View key={item.id} style={[styles.itemRow, { alignItems: 'center' }]}>
                <Findable id={item.id} />
                <TickBox label={item.name} checked onPress={() => toggle(item)} hitSize={44} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={[typography.body, { color: colors.textMuted }]}>{item.name}</Text>
                  {by ? <Text style={typography.tiny}>{by} got this</Text> : null}
                </View>
                <Field
                  placeholder="0,00"
                  accessibilityLabel={`Price of ${item.name}`}
                  keyboardType="decimal-pad"
                  defaultValue={item.priceCents != null ? amountText(item.priceCents, currency) : ''}
                  onChangeText={(text) => {
                    typing.current = { id: item.id, text };
                  }}
                  onEndEditing={(e) => savePrice(item.id, e.nativeEvent.text)}
                  containerStyle={{ marginBottom: 0 }}
                  style={{ width: 84, minHeight: 36, textAlign: 'right', paddingVertical: 6 }}
                />
              </View>
            );
          })}

          <Button
            label="Finish this shop"
            block
            onPress={finishRun}
            icon={<ArrowRightIcon size={14} color={colors.onAccent} />}
            style={{ marginTop: spacing.md }}
          />
          <Muted style={{ marginTop: spacing.sm }}>
            Clears what is ticked off the list. What you have bought more than once is suggested the
            next time.
          </Muted>
        </View>
      ) : null}
    </View>
  );
}

const styles = {
  itemRow: {
    flexDirection: 'row' as const,
    alignItems: 'flex-start' as const,
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: rules.row,
    borderBottomColor: colors.dividerSoft,
  },
  item: {
    paddingVertical: spacing.md,
    borderBottomWidth: rules.row,
    borderBottomColor: colors.dividerSoft,
  },
  remove: { minHeight: 32, alignSelf: 'flex-start' as const, marginTop: spacing.xs },
  strike: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    top: '55%' as const,
    height: 2,
    backgroundColor: colors.accent,
  },
};
