/**
 * Chores — the jobs that come round again, and whose turn they are.
 *
 * Sits behind the second segment on the Lists tab. Ticking a chore does not
 * close it: it schedules the next one and, when the chore takes turns, hands it
 * to the next person. Set into the roof is the split of the last 30 days in
 * each person's ink, so "who does more around here" is a bar rather than an
 * argument. None of that is there for one person, for whom it is a list of
 * what is due when. The rules themselves live in `shared/src/chores.ts`.
 *
 * Rendered inside the Lists screen's page, below its segments, so this is only
 * the rest of the roof and the body.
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
import {
  Avatar,
  Body,
  Button,
  Card,
  Field,
  Inset,
  Late,
  Muted,
  Roof,
  Row,
  Rows,
  Section,
  Seg,
  Tag,
  TickBox,
  rowStyle,
  useRoomFor,
  wholeHeight,
} from '../ui/components.js';
import { Findable } from '../ui/Findable.js';
import { colors, fonts, relativeDayInText, spacing, typography } from '../ui/theme.js';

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
    <>
      <Roof>
        {balance ? (
          <Inset>
            <Text style={[typography.label, { color: colors.onRoof }]}>Last 30 days</Text>
            {balance.some((load) => load.count > 0) ? (
              <Row gap={4}>
                {balance
                  .filter((load) => load.share > 0)
                  .map((load) => (
                    <View
                      key={load.memberId}
                      style={{
                        flex: load.share,
                        height: 18,
                        borderRadius: 6,
                        backgroundColor: memberColor(store, load.memberId),
                      }}
                    />
                  ))}
              </Row>
            ) : (
              <Muted>Once one of you ticks a chore off, the split of who did what shows up here.</Muted>
            )}
            <Row style={{ flexWrap: 'wrap', columnGap: spacing.lg }}>
              {balance.map((load) => (
                <Row key={load.memberId} style={{ flexShrink: 1 }}>
                  <Avatar name={memberName(store, load.memberId)} color={memberColor(store, load.memberId)} />
                  <Muted style={{ flexShrink: 1 }}>
                    {memberName(store, load.memberId)} · {load.count} done
                  </Muted>
                </Row>
              ))}
            </Row>
          </Inset>
        ) : null}

        <Field
          placeholder="Add a chore — “Take out the bins”"
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={addChore}
          returnKeyType="done"
          maxLength={TEXT_LIMITS.chores.title}
        />
      </Roof>

      <Body>
        {draft.trim() ? (
          <Card style={{ gap: spacing.lg }}>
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
            <Button label="Add chore" block onPress={addChore} />
          </Card>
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
          <Section key={section.label} title={section.label}>
            <Rows>
              {section.items.map((chore) => (
                <ChoreRow
                  key={chore.id}
                  chore={chore}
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
            </Rows>
          </Section>
        ))}
      </Body>
    </>
  );
}

function ChoreRow({
  chore,
  due,
  overdue,
  whose,
  onTick,
  onOpen,
}: {
  chore: Chore;
  due: string;
  overdue: boolean;
  /** Whose turn it is, or null where there is nobody to take turns with. */
  whose: { name: string; color: string } | null;
  onTick: () => void;
  onOpen: () => void;
}) {
  // “Overdue by 23 days” in one line, or else whose turn it is goes below it.
  const words = useRoomFor(136);

  return (
    <View style={rowStyle}>
      <Findable id={chore.id} />
      {chore.paused ? null : <TickBox label={chore.title} checked={false} onPress={onTick} />}
      <Row gap={spacing.md} style={{ flex: 1, flexWrap: 'wrap', rowGap: 6 }}>
        <Pressable
          style={[words, wholeHeight, { gap: 3 }]}
          onPress={onOpen}
          onLongPress={onOpen}
          accessibilityRole="button"
        >
          <Text style={[typography.body, { fontFamily: fonts.semi }]} numberOfLines={2}>
            {chore.title}
          </Text>
          {overdue ? (
            <Row style={{ flexWrap: 'wrap', columnGap: 6, rowGap: 4 }}>
              <Late>{due}</Late>
              <Text style={typography.tiny}>· {describeInterval(chore.everyDays)}</Text>
            </Row>
          ) : (
            <Text style={typography.tiny}>
              {due} · {describeInterval(chore.everyDays)}
            </Text>
          )}
        </Pressable>
        {whose === null ? null : (
          <View>
            {whose.name ? <Avatar name={whose.name} color={whose.color} /> : <Tag label="Anyone" />}
          </View>
        )}
      </Row>
    </View>
  );
}
