/**
 * One ledger: who's on it, what got spent, and the shortest way to settle up.
 *
 * The balances are computed on the phone from what is on it, so this screen
 * works on a beach with no signal.
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { count } from '../../src/projects/words.js';
import { memberColor, memberName, useRecords, useStore } from '../../src/store/useStore.js';
import { newId } from '../../src/util/id.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { summarizeTrip } from '../../../shared/src/split.js';
import { formatCents, parseAmountToCents } from '../../../shared/src/money.js';
import type { Expense, Settlement, SplitMode, Trip, TripMember } from '../../../shared/src/types.js';
import { MemberSquare, Button, Card, Tag, Field, Muted, Row } from '../../src/ui/components.js';
import { colors, fonts, memberInk, relativeDay, spacing, typography } from '../../src/ui/theme.js';

export default function TripScreen() {
  const { id: tripId } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const store = useStore();

  const trip = tripId ? (store.entities.trips[tripId] as unknown as Trip | undefined) : undefined;

  const allMembers = useRecords<TripMember>('tripMembers');
  const allExpenses = useRecords<Expense>('expenses');
  const allSettlements = useRecords<Settlement>('settlements');
  const members = useMemo(() => allMembers.filter((m) => m.tripId === tripId), [allMembers, tripId]);
  const expenses = useMemo(
    () => allExpenses.filter((e) => e.tripId === tripId).sort((a, b) => b.spentAt - a.spentAt),
    [allExpenses, tripId],
  );
  const settlements = useMemo(
    () => allSettlements.filter((s) => s.tripId === tripId),
    [allSettlements, tripId],
  );

  const summary = useMemo(
    () => summarizeTrip(members, expenses, settlements, trip?.currency ?? 'EUR'),
    [members, expenses, settlements, trip?.currency],
  );

  const [showAdd, setShowAdd] = useState(false);
  const [newMember, setNewMember] = useState('');

  // In an effect, not during render — setting navigation options while
  // rendering is a side effect React will complain about.
  useEffect(() => {
    if (trip?.name) navigation.setOptions({ title: trip.name });
  }, [navigation, trip?.name]);

  if (!trip || trip.deleted) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: spacing.lg }}>
        <Muted>This ledger has been deleted.</Muted>
      </View>
    );
  }

  /** People in the project go by what they are called there now. */
  const called = (member: TripMember) => memberName(store, member.userId) || member.name;
  const nameOf = (memberId: string) => {
    const member = members.find((m) => m.id === memberId);
    return member ? called(member) : 'Unknown';
  };
  // They keep their own ink here too; friends who are only on this ledger take
  // the inks after the first two, in the order they were added.
  const guests = members.filter((m) => !m.userId);
  const colorOf = (memberId: string) => {
    const member = members.find((m) => m.id === memberId);
    if (!member) return colors.neutral500;
    if (member.userId) return memberColor(store, member.userId);
    return memberInk(2 + guests.indexOf(member));
  };

  /** Whoever joined the project after this ledger was begun. */
  const notOnIt = store.members.filter((person) => !members.some((m) => m.userId === person.id));

  function addMember(name: string, userId: string | null = null, color = memberInk(2 + guests.length)) {
    if (!name.trim()) return;
    store.upsert('tripMembers', { id: newId('tm'), tripId: trip!.id, name: name.trim(), userId, color });
  }

  function addGuest() {
    addMember(newMember);
    setNewMember('');
  }

  function settle(fromMemberId: string, toMemberId: string, amountCents: number) {
    store.upsert('settlements', {
      id: newId('st'),
      tripId: trip!.id,
      fromMemberId,
      toMemberId,
      amountCents,
      settledAt: Date.now(),
      note: null,
    });
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl * 2 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={typography.heading}>{formatCents(summary.totalCents, trip.currency)}</Text>
          <Muted>{count(expenses.length, 'expense')}</Muted>
        </Row>
      </Card>

      {/* ---- Settle up ---- */}
      <Text style={[typography.heading, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>
        Settle up
      </Text>

      {summary.transfers.length === 0 ? (
        <Card>
          <Muted>Everyone’s square. Nothing to pay.</Muted>
        </Card>
      ) : (
        summary.transfers.map((transfer) => (
          <Card key={`${transfer.fromMemberId}-${transfer.toMemberId}`}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row style={{ flex: 1 }}>
                <MemberSquare name={nameOf(transfer.fromMemberId)} color={colorOf(transfer.fromMemberId)} size={24} />
                <Text style={typography.body}>→</Text>
                <MemberSquare name={nameOf(transfer.toMemberId)} color={colorOf(transfer.toMemberId)} size={24} />
                <Text style={[typography.body, { flex: 1 }]} numberOfLines={1}>
                  {nameOf(transfer.fromMemberId)} pays {nameOf(transfer.toMemberId)}
                </Text>
              </Row>
              <Text style={[typography.subheading, { color: colors.accent }]}>
                {formatCents(transfer.amountCents, trip.currency)}
              </Text>
            </Row>
            <Pressable
              hitSlop={8}
              accessibilityRole="button"
              style={{ marginTop: spacing.sm }}
              onPress={() =>
                Alert.alert(
                  'Mark as paid?',
                  `${nameOf(transfer.fromMemberId)} → ${nameOf(transfer.toMemberId)}: ${formatCents(transfer.amountCents, trip.currency)}`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Paid',
                      onPress: () =>
                        settle(transfer.fromMemberId, transfer.toMemberId, transfer.amountCents),
                    },
                  ],
                )
              }
            >
              <Text style={{ color: colors.text, fontSize: 13, fontFamily: fonts.headingSemi }}>
                Mark as paid
              </Text>
            </Pressable>
          </Card>
        ))
      )}

      {summary.problems.length > 0 ? (
        <Card style={{ borderColor: colors.accent }}>
          <Muted>
            {count(summary.problems.length, 'expense')} couldn’t be split — someone on it is no longer
            on this ledger.
          </Muted>
        </Card>
      ) : null}

      {/* ---- Balances ---- */}
      <Text style={[typography.heading, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>
        Balances
      </Text>
      {summary.balances.map((balance) => (
        <Card key={balance.memberId}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row style={{ flex: 1 }}>
              <MemberSquare name={nameOf(balance.memberId)} color={colorOf(balance.memberId)} size={26} />
              <View style={{ flex: 1 }}>
                <Text style={typography.body}>{nameOf(balance.memberId)}</Text>
                <Text style={typography.tiny}>
                  paid {formatCents(balance.paidCents, trip.currency)} · used{' '}
                  {formatCents(balance.owedCents, trip.currency)}
                </Text>
              </View>
            </Row>
            <Text
              style={{
                fontSize: 15,
                fontFamily: fonts.heading,
                color:
                  balance.netCents > 0
                    ? colors.text
                    : balance.netCents < 0
                      ? colors.accent
                      : colors.textMuted,
              }}
            >
              {balance.netCents === 0
                ? '—'
                : `${balance.netCents > 0 ? '+' : '−'}${formatCents(Math.abs(balance.netCents), trip.currency)}`}
            </Text>
          </Row>
        </Card>
      ))}

      <Row style={{ marginTop: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Field
            placeholder="Add someone to this ledger"
            value={newMember}
            onChangeText={setNewMember}
            onSubmitEditing={addGuest}
            returnKeyType="done"
            maxLength={TEXT_LIMITS.tripMembers.name}
            containerStyle={{ marginBottom: 0 }}
          />
        </View>
      </Row>
      {notOnIt.length > 0 ? (
        <Row style={{ flexWrap: 'wrap', marginTop: spacing.sm }} gap={spacing.xs}>
          {notOnIt.map((person) => (
            <Tag
              key={person.id}
              label={`+ ${person.name || 'Me'}`}
              onPress={() => addMember(person.name || 'Me', person.id, person.color)}
            />
          ))}
        </Row>
      ) : null}

      {/* ---- Expenses ---- */}
      <Row style={{ justifyContent: 'space-between', marginTop: spacing.lg, marginBottom: spacing.sm }}>
        <Text style={typography.heading}>Expenses</Text>
        <Pressable onPress={() => setShowAdd((v) => !v)} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: colors.accent, fontSize: 13, fontFamily: fonts.headingSemi }}>
            {showAdd ? 'Cancel' : '+ Add'}
          </Text>
        </Pressable>
      </Row>

      {showAdd ? (
        <AddExpense
          trip={trip}
          members={members}
          called={called}
          onDone={() => setShowAdd(false)}
        />
      ) : null}

      {expenses.length === 0 ? (
        <Muted>No expenses yet. Add what somebody paid and Hane works out who owes what.</Muted>
      ) : (
        expenses.map((expense) => (
          <Card key={expense.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={typography.body}>{expense.description}</Text>
                <Text style={typography.tiny}>
                  {nameOf(expense.paidBy)} paid · {relativeDay(expense.spentAt)} ·{' '}
                  {expense.splits.length} way{expense.splits.length === 1 ? '' : 's'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={typography.subheading}>
                  {formatCents(expense.amountCents, expense.currency)}
                </Text>
                {expense.currency !== trip.currency ? (
                  <Text style={typography.tiny}>
                    ≈{' '}
                    {formatCents(
                      Math.round((expense.amountCents / 100) * expense.rateToTrip * 100),
                      trip.currency,
                    )}
                  </Text>
                ) : null}
              </View>
            </Row>
            <Pressable
              hitSlop={8}
              accessibilityRole="button"
              style={{ marginTop: spacing.xs }}
              onPress={() =>
                Alert.alert('Delete this expense?', expense.description, [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => store.remove('expenses', expense.id),
                  },
                ])
              }
            >
              <Text style={{ color: colors.textFaint, fontSize: 12 }}>Delete</Text>
            </Pressable>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

/** The add-expense form: amount, who paid, and who it was for. */
function AddExpense({
  trip,
  members,
  called,
  onDone,
}: {
  trip: Trip;
  members: TripMember[];
  called: (member: TripMember) => string;
  onDone: () => void;
}) {
  const store = useStore();
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState<string>(
    members.find((m) => m.userId === store.user.id)?.id ?? members[0]?.id ?? '',
  );
  const [mode, setMode] = useState<SplitMode>('equal');
  const [participants, setParticipants] = useState<string[]>(members.map((m) => m.id));

  function toggleParticipant(memberId: string) {
    setParticipants((current) =>
      current.includes(memberId) ? current.filter((id) => id !== memberId) : [...current, memberId],
    );
  }

  function save() {
    const cents = parseAmountToCents(amount, trip.currency);
    if (!cents || cents <= 0) return Alert.alert('Enter an amount', 'How much was it?');
    if (!description.trim()) return Alert.alert('What was it for?', 'Give the expense a name.');
    if (participants.length === 0) return Alert.alert('Who was it for?', 'Pick at least one person.');
    if (!paidBy) return Alert.alert('Who paid?', 'Pick who put the money down.');

    store.upsert('expenses', {
      id: newId('exp'),
      tripId: trip.id,
      description: description.trim(),
      amountCents: cents,
      currency: trip.currency,
      rateToTrip: 1,
      paidBy,
      spentAt: Date.now(),
      category: null,
      splitMode: mode,
      splits: participants.map((memberId) => ({ memberId })),
      note: null,
    });

    setDescription('');
    setAmount('');
    onDone();
  }

  return (
    <Card>
      <Field
        placeholder="What was it?"
        value={description}
        onChangeText={setDescription}
        maxLength={TEXT_LIMITS.expenses.description}
      />
      <Field
        placeholder={`Amount in ${trip.currency}`}
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
      />

      <Text style={[typography.small, { marginBottom: spacing.xs }]}>Paid by</Text>
      <Row style={{ flexWrap: 'wrap', marginBottom: spacing.md }} gap={spacing.xs}>
        {members.map((member) => (
          <Tag
            key={member.id}
            label={called(member)}
            selected={paidBy === member.id}
            onPress={() => setPaidBy(member.id)}
          />
        ))}
      </Row>

      <Text style={[typography.small, { marginBottom: spacing.xs }]}>Split between</Text>
      <Row style={{ flexWrap: 'wrap', marginBottom: spacing.md }} gap={spacing.xs}>
        {members.map((member) => (
          <Tag
            key={member.id}
            label={called(member)}
            selected={participants.includes(member.id)}
            onPress={() => toggleParticipant(member.id)}
          />
        ))}
      </Row>

      <Row style={{ marginBottom: spacing.md }} gap={spacing.xs}>
        <Tag label="Evenly" selected={mode === 'equal'} onPress={() => setMode('equal')} />
        <Tag label="By shares" selected={mode === 'shares'} onPress={() => setMode('shares')} />
      </Row>

      <Button label="Add expense" onPress={save} />
    </Card>
  );
}
