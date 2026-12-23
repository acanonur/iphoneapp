/**
 * To-dos, chores and the shopping list.
 *
 * Three lists behind one segmented control, each with its own box to type in
 * right below it. Inside To do, the Things-style buckets are a row of chips
 * with a small count. Every item is a row with a tick box at the left, and the
 * words of what is ticked are grey. Chores live in `src/chores/ChoresList.tsx`.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { TabScreen } from '../../src/projects/ProjectPill.js';
import { count, nameList } from '../../src/projects/words.js';
import { newTodo, readTodo, ticked } from '../../src/store/create.js';
import { announcePresence } from '../../src/store/live.js';
import { memberName, memberColor, projects, useRecords, useStore } from '../../src/store/useStore.js';
import { askToDelete } from '../../src/util/askToDelete.js';
import { newId } from '../../src/util/id.js';
import { useNow } from '../../src/util/useNow.js';
import {
  Avatars,
  Body,
  Button,
  Field,
  Late,
  Muted,
  NoticeCard,
  Roof,
  Row,
  Rows,
  Section,
  Seg,
  Tag,
  TextTabs,
  TickBox,
  onceHere,
  rowStyle,
  useRoomFor,
  wholeHeight,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { ArrowRightIcon, TrashIcon } from '../../src/ui/icons.js';
import {
  colors,
  dueInText,
  fonts,
  radius,
  relativeDay,
  relativeDayInText,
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
    <TabScreen title="Lists">
      <FindablePage>
        <Roof continues>
          <Seg options={HALVES} value={half} onChange={(value) => router.setParams({ half: value })} />
        </Roof>
        {half === 'todo' ? <TodoList /> : half === 'chores' ? <ChoresList /> : <ShoppingList />}
      </FindablePage>
    </TabScreen>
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
    <>
      <Roof>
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
        />
      </Roof>

      <Body>
        <View style={{ gap: spacing.lg }}>
          <TextTabs
            tabs={bucketTabs}
            value={view}
            onChange={(value) => {
              setAddedTo(null);
              router.setParams({ view: value });
            }}
          />

          {view === 'today' && counts.overdue > 0 ? (
            <NoticeCard kicker="Overdue" tone="danger">
              {`${count(counts.overdue, 'thing')} past ${counts.overdue === 1 ? 'its' : 'their'} date — still here rather than hidden.`}
            </NoticeCard>
          ) : null}

          {visible.length === 0 ? (
            <Muted>{EMPTY_COPY[view]}</Muted>
          ) : view === 'upcoming' ? null : (
            <Rows>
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
            </Rows>
          )}
        </View>

        {view === 'upcoming'
          ? upcomingDays.map((day) => (
              <Section key={day.dayStart} title={relativeDay(day.dayStart)}>
                <Rows>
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
                </Rows>
              </Section>
            ))
          : null}

        <CopyNotice kind="reminders" />
      </Body>
    </>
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
    <View>
      <Findable id={task.id} onFound={() => setOpen(true)} />
      <View style={rowStyle}>
        <TickBox label={task.title} checked={task.done} onPress={() => onToggle(task)} />
        <Pressable
          style={styles.words}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((v) => !v)}
          onLongPress={remove}
        >
          <Text style={[typography.body, task.done && { color: colors.textMuted }]}>{task.title}</Text>

          {task.dueAt || (task.deferAt && task.deferAt > now) || by || task.notes ? (
            <Row style={{ flexWrap: 'wrap', columnGap: 10, rowGap: 4 }}>
              {task.dueAt ? (
                overdue ? (
                  <Late>due {dueInText(task.dueAt)}</Late>
                ) : (
                  <Text style={typography.tiny}>due {dueInText(task.dueAt)}</Text>
                )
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
      </View>

      {open ? (
        <View style={styles.details}>
          {task.notes ? <Muted>{task.notes}</Muted> : null}

          {!task.done ? (
            <>
              <View style={{ gap: spacing.sm }}>
                <Text style={typography.label}>Due</Text>
                <Row style={{ flexWrap: 'wrap' }}>
                  <Tag label="Today" onPress={() => onSchedule(task, 0)} />
                  <Tag label="Tomorrow" onPress={() => onSchedule(task, 1)} />
                  <Tag label="Next week" onPress={() => onSchedule(task, 7)} />
                  <Tag label="No date" onPress={() => onSchedule(task, null)} />
                </Row>
              </View>

              <View style={{ gap: spacing.sm }}>
                <Text style={typography.label}>Start (hides it until then)</Text>
                <Row style={{ flexWrap: 'wrap' }}>
                  <Tag label="Tomorrow" onPress={() => onDefer(task, 1)} />
                  <Tag label="Next week" onPress={() => onDefer(task, 7)} />
                  <Tag label="Next month" onPress={() => onDefer(task, 30)} />
                  <Tag label="Someday" onPress={() => onDefer(task, 120)} />
                  <Tag label="Now" onPress={() => onDefer(task, null)} />
                </Row>
              </View>
            </>
          ) : null}

          <Button
            label="Delete this to-do"
            variant="ghost"
            danger
            small
            onPress={remove}
            icon={<TrashIcon size={17} color={colors.danger} />}
            style={styles.remove}
          />
        </View>
      ) : null}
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
  /** A price needs a wider field with large text, and goes below the name where both do not fit. */
  const priceScale = Math.min(2, Math.max(1, useWindowDimensions().fontScale));
  const nameOfThing = useRoomFor(90);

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
    <>
      <Roof>
        {shoppers.length > 0 ? (
          <Row gap={10}>
            <Avatars
              members={shoppers.map(({ userId, name }) => ({ id: userId, name, color: memberColor(store, userId) }))}
              ground={colors.roof}
            />
            <Text style={styles.shoppers}>
              {nameList(shoppers.map((s) => s.name))} {shoppers.length === 1 ? 'is' : 'are'} in the shop too
            </Text>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: memberColor(store, shoppers[0]!.userId),
              }}
            />
          </Row>
        ) : null}

        <Field
          label="Add to the list"
          placeholder="2 kg tomatoes"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={() => add(draft)}
          returnKeyType="done"
          maxLength={TEXT_LIMITS.shoppingItems.name}
        />
      </Roof>

      <Body>
        {suggestions.length > 0 || items.length === 0 || todo.length > 0 ? (
          <View style={{ gap: spacing.lg }}>
            {suggestions.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                <Text style={[typography.label, { paddingHorizontal: 2 }]}>Usual suspects</Text>
                <Row style={{ flexWrap: 'wrap' }}>
                  {suggestions.map((s) => (
                    <Tag key={s.name} label={s.name} onPress={onceHere(() => add(s.name, s.category))} />
                  ))}
                </Row>
              </View>
            ) : null}

            {items.length === 0 ? (
              <Muted>
                {store.alone
                  ? 'The list is empty.'
                  : 'The list is empty. What you add shows up on everybody’s phone straight away.'}
              </Muted>
            ) : null}

            {todo.length > 0 ? (
              <Rows>
                {todo.map((item) => {
                  const by = store.alone ? '' : memberName(store, item.createdBy);
                  const open = opened === item.id;
                  return (
                    <View key={item.id}>
                      <Findable id={item.id} />
                      <View style={rowStyle}>
                        <TickBox label={item.name} checked={false} onPress={() => toggle(item)} />
                        <Pressable
                          style={styles.words}
                          accessibilityRole="button"
                          accessibilityLabel={[item.name, item.quantity, by && `added by ${by}`]
                            .filter(Boolean)
                            .join(', ')}
                          accessibilityState={{ expanded: open }}
                          onPress={() => setOpened(open ? null : item.id)}
                          onLongPress={() => remove(item)}
                        >
                          <Row gap={spacing.md} style={styles.thing}>
                            <View style={[nameOfThing, { gap: 3 }]}>
                              <Text style={typography.body}>{item.name}</Text>
                              {by ? <Text style={typography.tiny}>added by {by}</Text> : null}
                            </View>
                            {item.quantity ? <Text style={styles.quantity}>{item.quantity}</Text> : null}
                          </Row>
                        </Pressable>
                      </View>
                      {open ? (
                        <View style={styles.details}>
                          <Button
                            label="Take off the list"
                            variant="ghost"
                            danger
                            small
                            onPress={() => remove(item)}
                            icon={<TrashIcon size={17} color={colors.danger} />}
                            style={styles.remove}
                          />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </Rows>
            ) : null}
          </View>
        ) : null}

        {got.length > 0 ? (
          <View style={{ gap: spacing.lg }}>
            <Section
              title={`In the trolley (${got.length})`}
              meta={spent > 0 ? <Text style={typography.subheading}>{formatCents(spent, currency)}</Text> : null}
            >
              <Rows>
                {got.map((item) => {
                  const by = store.alone ? '' : memberName(store, item.checkedBy);
                  return (
                    <View key={item.id} style={rowStyle}>
                      <Findable id={item.id} />
                      <TickBox label={item.name} checked onPress={() => toggle(item)} />
                      <Row gap={spacing.md} style={{ flex: 1, flexWrap: 'wrap', rowGap: 6 }}>
                        <View style={[nameOfThing, { gap: 3 }]}>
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
                          maxFontSizeMultiplier={2}
                          style={{
                            width: 84 * priceScale,
                            minHeight: 44,
                            paddingVertical: 8,
                            paddingHorizontal: 12,
                            borderRadius: radius.md,
                            textAlign: 'right',
                            fontFamily: item.priceCents != null ? fonts.bold : fonts.body,
                          }}
                        />
                      </Row>
                    </View>
                  );
                })}
              </Rows>
            </Section>

            <View style={{ gap: spacing.sm }}>
              <Button
                label="Finish this shop"
                block
                onPress={finishRun}
                icon={<ArrowRightIcon size={20} color={colors.onAccent} />}
              />
              <Muted>
                Clears what is ticked off the list. What you have bought more than once is suggested the
                next time.
              </Muted>
            </View>
          </View>
        ) : null}
      </Body>
    </>
  );
}

const styles = StyleSheet.create({
  words: { ...wholeHeight, flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 3 },
  // Below the words, not below the tick box.
  details: { gap: 14, paddingTop: 4, paddingLeft: 38, paddingBottom: 14 },
  remove: { alignSelf: 'flex-start' },
  shoppers: { fontFamily: fonts.semi, fontSize: 15, lineHeight: 20, color: colors.onRoof, flexShrink: 1 },
  thing: { flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: 3 },
  quantity: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, color: colors.text, flexShrink: 0 },
});
