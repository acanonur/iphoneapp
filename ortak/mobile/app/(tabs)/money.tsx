/**
 * Money — shared costs, split fairly.
 *
 * A ledger is a list of who paid for what and who it was for. One of them is
 * the **Everyday** ledger, for the running costs of living together — the
 * groceries somebody paid for, the electricity bill — and the rest are trips
 * and one-offs with friends, who do not need the app to be in one. They are the
 * same thing underneath (a `Trip`), which is why a holiday and the household
 * settle up with the same arithmetic.
 */

import { useMemo, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { TabScreen } from '../../src/projects/ProjectPill.js';
import { count } from '../../src/projects/words.js';
import { projects, useRecords, useStore } from '../../src/store/useStore.js';
import { newId } from '../../src/util/id.js';
import { participantFor } from '../../../shared/src/ledger.js';
import { TEXT_LIMITS } from '../../../shared/src/limits.js';
import { summarizeTrip, personalView } from '../../../shared/src/split.js';
import { formatCents } from '../../../shared/src/money.js';
import type { Expense, Settlement, Trip, TripMember } from '../../../shared/src/types.js';
import {
  Body,
  Button,
  Card,
  Field,
  Muted,
  NoticeCard,
  Page,
  Roof,
  Row,
  Section,
} from '../../src/ui/components.js';
import { colors, fonts, relativeDay, spacing, typography } from '../../src/ui/theme.js';

/** The name that marks the household's running ledger. */
const EVERYDAY = 'Everyday';

export default function MoneyScreen() {
  const router = useRouter();
  const project = useStore((s) => s.project);
  const people = useStore((s) => s.members);
  const alone = useStore((s) => s.alone);
  const [name, setName] = useState('');

  const trips = useRecords<Trip>('trips');
  const members = useRecords<TripMember>('tripMembers');
  const expenses = useRecords<Expense>('expenses');
  const settlements = useRecords<Settlement>('settlements');

  const rows = useMemo(
    () =>
      trips
        .filter((t) => !t.archived)
        .sort(
          (a, b) =>
            Number(b.name === EVERYDAY) - Number(a.name === EVERYDAY) ||
            (b.startsAt ?? b.updatedAt) - (a.startsAt ?? a.updatedAt),
        )
        .map((trip) => {
          const tripMembers = members.filter((m) => m.tripId === trip.id);
          const summary = summarizeTrip(
            tripMembers,
            expenses.filter((e) => e.tripId === trip.id),
            settlements.filter((s) => s.tripId === trip.id),
            trip.currency,
          );
          const me = tripMembers.find((m) => m.userId === project.user.id);
          return {
            trip,
            memberCount: tripMembers.length,
            summary,
            myNet: me ? personalView(summary, me.id).netCents : null,
          };
        }),
    [trips, members, expenses, settlements, project.user.id],
  );

  const hasEveryday = trips.some((t) => !t.archived && t.name === EVERYDAY);

  function createTrip(preset?: string) {
    const title = (preset ?? name).trim();
    if (!title) return;

    const tripId = newId('trip');
    projects.edit(project.id, 'trips', [
      {
        id: tripId,
        name: title,
        currency: project.baseCurrency,
        startsAt: null,
        endsAt: null,
        notes: null,
        archived: false,
      },
    ]);

    // Everyone in the project is on it from the start; other friends get added
    // in the ledger itself.
    projects.edit(
      project.id,
      'tripMembers',
      people.map((person) => participantFor(tripId, person, [], people)),
    );

    setName('');
    router.push(`/trip/${tripId}`);
  }

  return (
    <TabScreen title="Money">
      <Page>
        <Roof>
          {alone || hasEveryday ? null : (
            <NoticeCard kicker="Everyday costs">
              <Muted>
                One running ledger for all of you — groceries, bills, the takeaway somebody paid for.
                Log it as it happens and settle up whenever you like.
              </Muted>
              <Button
                label="Start the everyday ledger"
                block
                onPress={() => createTrip(EVERYDAY)}
                style={{ marginTop: spacing.sm }}
              />
            </NoticeCard>
          )}

          <Field
            placeholder="New ledger — “Antalya with the gang”"
            value={name}
            onChangeText={setName}
            onSubmitEditing={() => createTrip()}
            returnKeyType="done"
            maxLength={TEXT_LIMITS.trips.name}
          />
        </Roof>

        <Body>
          {rows.length === 0 ? (
            <Card>
              <Text style={typography.subheading}>No ledgers yet</Text>
              <Muted>
                Make one for a holiday, add whoever is coming — including friends who don’t use the app
                — and log what each person pays. Hane works out how to settle up in only a few
                transfers.
              </Muted>
            </Card>
          ) : (
            <Section title="Ledgers">
              {rows.map(({ trip, memberCount, summary, myNet }) => (
                <Card key={trip.id} onPress={() => router.push(`/trip/${trip.id}`)}>
                  <Row gap={spacing.md} style={styles.line}>
                    <Text style={[typography.subheading, { flexGrow: 1, flexBasis: '55%' }]}>
                      {trip.name}
                    </Text>
                    <Text style={styles.sum}>{formatCents(summary.totalCents, trip.currency)}</Text>
                  </Row>

                  <Row gap={spacing.md} style={styles.line}>
                    <Muted style={{ flexGrow: 1 }}>
                      {count(memberCount, 'person', 'people')}
                      {trip.startsAt ? ` · ${relativeDay(trip.startsAt)}` : ''}
                    </Muted>
                    {myNet !== null && myNet !== 0 ? (
                      <Text style={[styles.sum, { color: myNet > 0 ? colors.success : colors.danger }]}>
                        {myNet > 0 ? 'you are owed ' : 'you owe '}
                        {formatCents(Math.abs(myNet), trip.currency)}
                      </Text>
                    ) : (
                      <Muted>{myNet === null ? 'you are not on it' : 'settled'}</Muted>
                    )}
                  </Row>
                </Card>
              ))}
            </Section>
          )}

          {name.trim() ? (
            <Button label="New ledger" variant="secondary" onPress={() => createTrip()} />
          ) : null}
        </Body>
      </Page>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  // What does not fit beside the words any more, with large text, goes below them.
  line: { flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: spacing.xs },
  sum: { ...typography.small, fontFamily: fonts.bold },
});
