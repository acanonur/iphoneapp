/**
 * Chores — the jobs that come round again, and whose turn they are.
 *
 * Sits behind the third segment on the Lists tab. Ticking a chore does not
 * close it: it schedules the next one and, when the chore takes turns, hands it
 * to the next person. The card at the top shows the split of the last 30 days
 * in each person's ink, so "who does more around here" is a bar rather than an
 * argument. None of that is there for one person, for whom it is a list of
 * what is due when. The rules themselves live in `shared/src/chores.ts`.
 *
 * Rendered inside the Lists screen's ScrollView, so this is a plain View.
 */

import { useState } from 'react';
import { Alert, Pressable, Text, View, type AlertButton } from 'react-native';
import * as Haptics from 'expo-haptics';
import { memberName, memberColor, projects, useRecords, useStore } from '../store/useStore.js';
import { askToDelete } from '../util/askToDelete.js';
import { newId } from '../util/id.js';
import { useNow } from '../util/useNow.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { dayStart, deviceOffset } from '../../../shared/src/localTime.js';
import {
  choreBalance,
  choreStatus,
  completeChore,
  describeDue,
  describeInterval,
  groupChores,
  undoLastCompletion,
  type ChoreMode,
  type ChoreOptions,
} from '../../../shared/src/chores.js';
import type { Chore } from '../../../shared/src/types.js';
import { Button, Card, Field, Kicker, MemberSquare, Muted, Row, Seg, Tag, TickBox } from '../ui/components.js';
import { Findable } from '../ui/Findable.js';
import { colors, fonts, radius, relativeDayInText, spacing, typography } from '../ui/theme.js';

const INTERVALS: readonly (readonly [number, string])[] = [
  [1, 'Daily'],
  [3, 'Every 3 days'],
  [7, 'Weekly'],
  [14, 'Every 2 weeks'],
  [30, 'Monthly'],
];

const EFFORTS: readonly (readonly [number, string])[] = [
  [1, 'Quick'],
  [2, 'Medium'],
  [3, 'Big job'],
];

export function ChoresList() {
  const store = useStore();
  const [draft, setDraft] = useState('');
  const [everyDays, setEveryDays] = useState(7);
  const [chosenMode, setMode] = useState<ChoreMode>('rotate');
  const [effort, setEffort] = useState(1);

  // With nobody to take turns with, it is simply there to be done. That also
  // makes it anybody's once there are others.
  const mode = store.alone ? 'anyone' : chosenMode;

  const now = useNow();
  const opts: ChoreOptions = { now, utcOffsetMinutes: deviceOffset };
  const memberIds = store.members.map((m) => m.id);

  const chores = useRecords<Chore>('chores');
  const groups = groupChores(chores, opts);
  const balance = chores.length > 0 && memberIds.length >= 2 ? choreBalance(chores, memberIds, opts) : null;

  function addChore() {
    const title = draft.trim();
    if (!title) return;

    store.upsert('chores', {
      id: newId('chore'),
      title,
      everyDays,
      nextDueAt: dayStart(now, deviceOffset),
      mode,
      assigneeId: mode === 'anyone' ? null : store.user.id,
      effort,
      history: [],
      paused: false,
    });
    setDraft('');
  }

  function complete(chore: Chore) {
    void Haptics.selectionAsync();
    store.upsert('chores', { ...chore, ...completeChore(chore, store.user.id, memberIds, opts) });
  }

  function openMenu(chore: Chore) {
    const buttons: AlertButton[] = [];

    // Somebody else may have ticked or deleted it while the menu was open.
    const change = (by: (latest: Chore) => Partial<Chore> | null) => () => {
      const latest = projects.active.entities.chores[chore.id] as unknown as Chore | undefined;
      const changed = latest && by(latest);
      if (changed) store.upsert('chores', { ...changed, id: chore.id });
    };

    if (chore.history.length > 0) {
      buttons.push({
        text: 'Undo last tick',
        onPress: change((latest) => undoLastCompletion(latest, opts)),
      });
    }

    buttons.push({
      text: chore.paused ? 'Resume' : 'Pause',
      onPress: change(() =>
        // A chore resumed after a month away is due now, not a month overdue.
        chore.paused ? { paused: false, nextDueAt: dayStart(now, deviceOffset) } : { paused: true },
      ),
    });
    buttons.push({
      text: 'Delete',
      style: 'destructive',
      onPress: () => askToDelete('Delete this chore?', chore.title, () => store.remove('chores', chore.id)),
    });
    buttons.push({ text: 'Cancel', style: 'cancel' });

    const last = chore.history[chore.history.length - 1];
    const detail = [
      describeInterval(chore.everyDays),
      last &&
        (store.alone
          ? `last done ${relativeDayInText(last.at)}`
          : `last done by ${memberName(store, last.by) || 'someone'}`),
    ]
      .filter(Boolean)
      .join(' · ');

    // Android shows three buttons at most, so there has to be another way out.
    Alert.alert(chore.title, detail, buttons, { cancelable: true });
  }

  const sections: { label: string; items: Chore[] }[] = [
    { label: 'To do', items: groups.due },
    { label: 'Coming up', items: groups.upcoming },
    { label: 'Paused', items: groups.paused },
  ].filter((s) => s.items.length > 0);

  return (
    <View style={{ marginTop: spacing.lg }}>
      {balance ? (
        <Card>
          <Kicker>Last 30 days</Kicker>
          {balance.some((load) => load.count > 0) ? (
            <View
              style={{
                flexDirection: 'row',
                height: 10,
                gap: 2,
                borderRadius: radius.pill,
                overflow: 'hidden',
                backgroundColor: colors.surfaceAlt,
                marginVertical: spacing.xs,
              }}
            >
              {balance
                .filter((load) => load.share > 0)
                .map((load) => (
                  <View
                    key={load.memberId}
                    style={{ flex: load.share, backgroundColor: memberColor(store, load.memberId) }}
                  />
                ))}
            </View>
          ) : (
            <Muted>Once one of you ticks a chore off, the split of who did what shows up here.</Muted>
          )}
          <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            {balance.map((load) => (
              <Row key={load.memberId} gap={6}>
                <MemberSquare
                  name={memberName(store, load.memberId)}
                  color={memberColor(store, load.memberId)}
                  size={20}
                />
                <Text style={typography.small}>
                  {memberName(store, load.memberId)} · {load.count} done
                </Text>
              </Row>
            ))}
          </Row>
        </Card>
      ) : null}

      <Field
        placeholder="Add a chore — “Take out the bins”"
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={addChore}
        returnKeyType="done"
        maxLength={TEXT_LIMITS.chores.title}
      />

      {draft.trim() ? (
        <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
          <Row style={{ flexWrap: 'wrap' }}>
            {INTERVALS.map(([days, label]) => (
              <Tag key={days} label={label} selected={everyDays === days} onPress={() => setEveryDays(days)} />
            ))}
          </Row>
          {store.alone ? null : (
            <>
              <Seg
                options={[
                  { value: 'rotate', label: 'Take turns' },
                  { value: 'fixed', label: 'Mine' },
                  { value: 'anyone', label: 'Whoever' },
                ]}
                value={mode}
                onChange={setMode}
              />
              <Row style={{ flexWrap: 'wrap' }}>
                {EFFORTS.map(([level, label]) => (
                  <Tag key={level} label={label} selected={effort === level} onPress={() => setEffort(level)} />
                ))}
              </Row>
            </>
          )}
          <Button label="Add chore" onPress={addChore} />
        </View>
      ) : null}

      {chores.length === 0 ? (
        <Card>
          <Text style={typography.subheading}>No chores yet</Text>
          <Muted>
            Add the jobs that come round again — bins, laundry, the bathroom. Ticking one off
            brings it back when it is due again
            {store.alone ? '.' : ', and Hane keeps count of whose turn it is and who did what.'}
          </Muted>
        </Card>
      ) : null}

      {sections.map((section) => (
        <View key={section.label} style={{ marginTop: spacing.md }}>
          <Kicker style={{ marginBottom: spacing.sm }}>{section.label}</Kicker>
          <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
            {section.items.map((chore, index) => (
              <ChoreRow
                key={chore.id}
                chore={chore}
                first={index === 0}
                due={describeDue(chore, opts)}
                overdue={choreStatus(chore, opts) === 'overdue'}
                whose={
                  store.alone
                    ? null
                    : { name: memberName(store, chore.assigneeId), color: memberColor(store, chore.assigneeId) }
                }
                onTick={() => complete(chore)}
                onOpen={() => openMenu(chore)}
              />
            ))}
          </Card>
        </View>
      ))}
    </View>
  );
}

function ChoreRow({
  chore,
  first,
  due,
  overdue,
  whose,
  onTick,
  onOpen,
}: {
  chore: Chore;
  first: boolean;
  due: string;
  overdue: boolean;
  /** Whose turn it is, or null where there is nobody to take turns with. */
  whose: { name: string; color: string } | null;
  onTick: () => void;
  onOpen: () => void;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.md,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: colors.dividerSoft,
      }}
    >
      <Findable id={chore.id} />
      {chore.paused ? null : <TickBox label={chore.title} checked={false} onPress={onTick} hitSize={44} />}
      <Pressable style={{ flex: 1 }} onPress={onOpen} onLongPress={onOpen} accessibilityRole="button">
        <Text style={[typography.body, { fontFamily: fonts.headingSemi }]} numberOfLines={2}>
          {chore.title}
        </Text>
        <Text style={[typography.small, overdue && { color: colors.danger }]}>
          {due} · {describeInterval(chore.everyDays)}
        </Text>
      </Pressable>
      {whose === null ? null : whose.name ? (
        <MemberSquare name={whose.name} color={whose.color} size={26} />
      ) : (
        <Tag label="Anyone" />
      )}
    </View>
  );
}
