/**
 * One ledger: who's on it, what got spent, and the shortest way to settle up.
 *
 * The balances are computed on the phone from what is on it, so this screen
 * works on a beach with no signal.
 */

import { useEffect, useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { count } from '../../src/projects/words.js';
import { memberColor, memberName, projects, useRecords, useStore } from '../../src/store/useStore.js';
import { askToDelete } from '../../src/util/askToDelete.js';
import { newId } from '../../src/util/id.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { deletePayment, guestFor, participantFor, payDebt } from '../../../shared/src/ledger.js';
import { summarizeTrip, type Transfer } from '../../../shared/src/split.js';
import { formatCents, parseAmountToCents } from '../../../shared/src/money.js';
import type { Expense, Member, Settlement, SplitMode, Trip, TripMember } from '../../../shared/src/types.js';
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
  Screen,
  Section,
  Seg,
  Tag,
  rowStyle,
  useRoomFor,
} from '../../src/ui/components.js';
import { Findable, FindablePage } from '../../src/ui/Findable.js';
import { colors, fonts, memberInk, radius, relativeDay, spacing, typography } from '../../src/ui/theme.js';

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
    () => allSettlements.filter((s) => s.tripId === tripId).sort((a, b) => b.settledAt - a.settledAt),
    [allSettlements, tripId],
  );

  const summary = useMemo(
    () => summarizeTrip(members, expenses, settlements, trip?.currency ?? 'EUR'),
    [members, expenses, settlements, trip?.currency],
  );

  const [showAdd, setShowAdd] = useState(false);
  const [newMember, setNewMember] = useState('');
  const nameAndSums = useRoomFor(150);

  // In an effect, not during render — setting navigation options while
  // rendering is a side effect React will complain about.
  useEffect(() => {
    if (trip?.name) navigation.setOptions({ title: trip.name });
  }, [navigation, trip?.name]);

  if (!trip || trip.deleted) {
    return (
      <Screen>
        <Muted>This ledger has been deleted.</Muted>
      </Screen>
    );
  }

  /** People in the project go by what they are called there now. */
  const called = (member: TripMember) => memberName(store, member.userId) || member.name || 'Me';
  const nameOf = (memberId: string) => {
    const member = members.find((m) => m.id === memberId);
    return member ? called(member) : 'Unknown';
  };
  /** In words, nobody is called by their name on their own phone. */
  const isMe = (memberId: string) => members.some((m) => m.id === memberId && m.userId === store.user.id);
  const who = (memberId: string, you = 'You') => (isMe(memberId) ? you : nameOf(memberId));
  // They keep their own ink here too; friends who are only on this ledger take
  // the inks after the first two, in the order they were added.
  const guests = members.filter((m) => !m.userId);
  const colorOf = (memberId: string) => {
    const member = members.find((m) => m.id === memberId);
    if (!member) return colors.nobody;
    if (member.userId) return memberColor(store, member.userId);
    return memberInk(2 + guests.indexOf(member));
  };

  /** Whoever joined the project after this ledger was begun. */
  const notOnIt = store.members.filter((person) => !members.some((m) => m.userId === person.id));

  function addGuest() {
    if (!newMember.trim()) return;
    store.upsert('tripMembers', guestFor(trip!.id, newMember, members, memberInk(2 + guests.length)));
    setNewMember('');
  }

  /** Whoever comes back goes on where they stopped. But somebody new can have the same name. */
  function putOn(person: Member) {
    const put = (participants: TripMember[]) =>
      store.upsert('tripMembers', participantFor(trip!.id, person, participants, store.members));
    const { id } = participantFor(trip!.id, person, members, store.members);
    const before = members.find((member) => member.id === id);
    if (!before) return put(members);

    const me = person.id === store.user.id;
    Alert.alert(
      me ? 'Were you on this ledger before?' : `Is this the same ${person.name}?`,
      `Somebody called ${before.name} was on it and has left the project. ${
        me ? 'If that was you, what you paid and owe stays yours.' : 'If it is the same person, what they paid and owe stays theirs.'
      }`,
      [
        { text: me ? 'No' : 'Somebody else', onPress: () => put([]) },
        { text: me ? 'Yes' : 'The same', onPress: () => put(members) },
      ],
    );
  }

  function askIfPaid(transfer: Transfer, says: string) {
    Alert.alert('Mark as paid?', says, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Paid',
        onPress: () => {
          if (payDebt(projects, trip!.id, transfer)) return;
          Alert.alert(
            'This has just changed',
            'Somebody else may have marked it as paid already. Have another look at what is owed now.',
          );
        },
      },
    ]);
  }

  function deleteLedger() {
    const all = { trips: [trip!], tripMembers: members, expenses, settlements };
    for (const [kind, rows] of Object.entries(all)) {
      projects.edit(store.project.id, kind as keyof typeof all, [], rows.map((row) => row.id));
    }
    // Unless something has been shared since, and is on top of this.
    if (navigation.isFocused()) navigation.goBack();
  }

  return (
    <FindablePage>
      <Roof>
        <Row
          gap={spacing.md}
          style={{ flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', rowGap: 4 }}
        >
          <Text
            style={{ fontFamily: fonts.display, fontSize: 42, lineHeight: 46, color: colors.onRoof }}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.6}
          >
            {formatCents(summary.totalCents, trip.currency)}
          </Text>
          <Muted>{count(expenses.length, 'expense')}</Muted>
        </Row>
      </Roof>

      <Body>
        <Section title="Settle up">
          {summary.transfers.length === 0 ? (
            <Muted>Everyone’s square. Nothing to pay.</Muted>
          ) : (
            summary.transfers.map((transfer) => {
              const { fromMemberId: from, toMemberId: to } = transfer;
              const amount = formatCents(transfer.amountCents, trip.currency);
              const says = `${who(from)} ${isMe(from) ? 'pay' : 'pays'} ${who(to, 'you')}`;
              return (
                <Card key={`${from}-${to}`} style={{ gap: spacing.md }}>
                  <View accessible accessibilityLabel={`${says}: ${amount}`}>
                    <Row gap={spacing.md} style={styles.line}>
                      <View style={styles.words}>
                        <Row style={{ flexWrap: 'wrap' }}>
                          <Avatar name={nameOf(from)} color={colorOf(from)} />
                          <Text style={typography.body}>→</Text>
                          <Avatar name={nameOf(to)} color={colorOf(to)} />
                          <Text style={[styles.name, { flexShrink: 1 }]}>{says}</Text>
                        </Row>
                      </View>
                      <Text style={[typography.subheading, isMe(from) && { color: colors.danger }]}>
                        {amount}
                      </Text>
                    </Row>
                  </View>
                  <Button
                    label="Mark as paid"
                    variant="secondary"
                    small
                    onPress={() => askIfPaid(transfer, `${says}: ${amount}`)}
                    style={{ alignSelf: 'flex-start' }}
                  />
                </Card>
              );
            })
          )}

          {settlements.length > 0 ? (
            <Rows>
              {settlements.map((payment) => (
                <View key={payment.id} style={styles.entry}>
                  <Row gap={spacing.md} style={styles.line}>
                    <View style={[styles.words, { gap: 2 }]}>
                      <Text style={styles.name}>
                        {who(payment.fromMemberId)} paid {who(payment.toMemberId, 'you')}
                      </Text>
                      <Text style={typography.tiny}>{relativeDay(payment.settledAt)}</Text>
                    </View>
                    <View style={styles.sum}>
                      <Text style={typography.subheading}>
                        {formatCents(payment.amountCents, trip.currency)}
                      </Text>
                      <DeleteLink
                        question="Delete this payment?"
                        what="What it settled is owed again."
                        onDelete={() => deletePayment(projects, payment)}
                      />
                    </View>
                  </Row>
                </View>
              ))}
            </Rows>
          ) : null}

          {summary.problems.length > 0 ? (
            <Card tone="danger">
              <Text style={typography.body}>
                {count(summary.problems.length, 'expense')} couldn’t be split. Someone on it is no longer on
                this ledger, or its numbers can’t be right.
              </Text>
            </Card>
          ) : null}
        </Section>

        <Section title="Balances">
          <Rows>
            {summary.balances.map((balance) => (
              <View key={balance.memberId} style={[rowStyle, styles.line]}>
                <Row gap={spacing.md} style={nameAndSums}>
                  <Avatar name={nameOf(balance.memberId)} color={colorOf(balance.memberId)} size={38} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.name}>{who(balance.memberId)}</Text>
                    {/* Too long for one line, it breaks between the two and not inside one of them. */}
                    <View accessible style={styles.sums}>
                      <Text style={typography.tiny}>
                        paid {formatCents(balance.paidCents, trip.currency)} ·
                      </Text>
                      <Text style={typography.tiny}>used {formatCents(balance.owedCents, trip.currency)}</Text>
                    </View>
                  </View>
                </Row>
                <Text
                  style={[
                    typography.subheading,
                    balance.netCents < 0 && { color: colors.danger },
                    balance.netCents === 0 && { color: colors.textMuted },
                  ]}
                >
                  {balance.netCents === 0
                    ? '—'
                    : (balance.netCents > 0 ? '+' : '−') +
                      formatCents(Math.abs(balance.netCents), trip.currency)}
                </Text>
              </View>
            ))}
          </Rows>

          <Field
            placeholder="Add someone to this ledger"
            value={newMember}
            onChangeText={setNewMember}
            onSubmitEditing={addGuest}
            returnKeyType="done"
            maxLength={TEXT_LIMITS.tripMembers.name}
          />
          {notOnIt.length > 0 ? (
            <Row style={{ flexWrap: 'wrap' }}>
              {notOnIt.map((person) => (
                <Tag
                  key={person.id}
                  label={`+ ${person.id === store.user.id ? 'You' : person.name}`}
                  onPress={() => putOn(person)}
                />
              ))}
            </Row>
          ) : null}
        </Section>

        <Section
          title="Expenses"
          action={{ label: showAdd ? 'Cancel' : '+ Add', onPress: () => setShowAdd((v) => !v) }}
        >
          {showAdd ? (
            <AddExpense
              trip={trip}
              members={members}
              called={(member) => who(member.id)}
              onDone={() => setShowAdd(false)}
            />
          ) : null}

          {expenses.length === 0 ? (
            <Muted>No expenses yet. Add what somebody paid and Mandalina works out who owes what.</Muted>
          ) : (
            <Rows>
              {expenses.map((expense) => (
                <View key={expense.id} style={styles.entry}>
                  <Findable id={expense.id} />
                  <Row gap={spacing.md} style={styles.line}>
                    <View style={[styles.words, { gap: 2 }]}>
                      <Text style={styles.name}>{expense.description}</Text>
                      <Text style={typography.tiny}>
                        {who(expense.paidBy)} paid · {relativeDay(expense.spentAt)} ·{' '}
                        {expense.splits.length}
                        {'\u00a0'}way{expense.splits.length === 1 ? '' : 's'}
                      </Text>
                    </View>
                    <View style={styles.sum}>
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
                      <DeleteLink
                        question="Delete this expense?"
                        what={expense.description}
                        onDelete={() => store.remove('expenses', expense.id)}
                      />
                    </View>
                  </Row>
                </View>
              ))}
            </Rows>
          )}
        </Section>

        <Button
          label="Delete this ledger"
          variant="ghost"
          danger
          onPress={() => askToDelete(`Delete ${trip.name}?`, 'Its expenses go with it.', deleteLedger)}
        />
      </Body>
    </FindablePage>
  );
}

function DeleteLink({
  question,
  what,
  onDelete,
}: {
  question: string;
  what: string;
  onDelete: () => void;
}) {
  return (
    <Button
      label="Delete"
      variant="ghost"
      danger
      small
      onPress={() => askToDelete(question, what, onDelete)}
      // It takes up a line of small text, and can be tapped above and below it as well.
      style={{ marginVertical: -10 }}
    />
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
  const me = members.find((m) => m.userId === store.user.id)?.id;
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  /** Nobody, for somebody who is not on the ledger: `save` asks. */
  const [paidBy, setPaidBy] = useState(me ?? '');
  const [mode, setMode] = useState<SplitMode>('equal');
  const [participants, setParticipants] = useState<string[]>(members.map((m) => m.id));
  /** As typed. Everybody has one until somebody says otherwise. */
  const [shares, setShares] = useState<Record<string, string>>({});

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
      splits: participants.map((memberId) =>
        mode === 'shares'
          ? { memberId, weight: Number((shares[memberId] ?? '1').replace(',', '.')) || 0 }
          : { memberId },
      ),
      note: null,
    });

    setDescription('');
    setAmount('');
    onDone();
  }

  return (
    <Card style={{ gap: spacing.lg }}>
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

      <View style={{ gap: spacing.sm }}>
        <Text style={typography.label}>Paid by</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          {members.map((member) => (
            <Tag
              key={member.id}
              label={called(member)}
              selected={paidBy === member.id}
              onPress={() => setPaidBy(member.id)}
            />
          ))}
        </Row>
      </View>

      <View style={{ gap: spacing.sm }}>
        <Text style={typography.label}>Split between</Text>
        <Row style={{ flexWrap: 'wrap' }}>
          {members.map((member) => (
            <Tag
              key={member.id}
              label={called(member)}
              selected={participants.includes(member.id)}
              onPress={() => toggleParticipant(member.id)}
            />
          ))}
        </Row>
      </View>

      <Seg
        options={[
          { value: 'equal', label: 'Evenly' },
          { value: 'shares', label: 'By shares' },
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === 'shares' ? (
        <View style={{ gap: spacing.sm }}>
          {members
            .filter((member) => participants.includes(member.id))
            .map((member) => (
              <Row key={member.id}>
                <Text style={[typography.body, { flex: 1 }]}>{called(member)}</Text>
                <Field
                  accessibilityLabel={member.id === me ? 'Your shares' : `Shares of ${called(member)}`}
                  keyboardType="decimal-pad"
                  value={shares[member.id] ?? '1'}
                  onChangeText={(text) => setShares((current) => ({ ...current, [member.id]: text }))}
                  selectTextOnFocus
                  style={{
                    width: 84,
                    minHeight: 44,
                    paddingVertical: 8,
                    borderRadius: radius.md,
                    textAlign: 'right',
                  }}
                />
              </Row>
            ))}
        </View>
      ) : null}

      <Button label="Add expense" block onPress={save} />
    </Card>
  );
}

const styles = StyleSheet.create({
  // Where a sum would leave too little room for what it is about, with large text, it goes below.
  line: { flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: spacing.xs },
  words: { flexGrow: 1, flexBasis: '55%' },
  name: { ...typography.body, fontFamily: fonts.semi },
  sum: { alignItems: 'flex-end', gap: 2 },
  sums: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 3 },
  entry: { paddingVertical: 14 },
});
