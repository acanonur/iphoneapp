/**
 * Writing in a ledger that is open on several phones.
 *
 * People who share costs often stand next to each other when they tap: one has
 * just handed the other fifty euros, and both mark it as paid. So the records
 * made here do not get a random id. The same thing done on two phones has the
 * same one, and is one thing again as soon as they have heard from each other.
 */

import { foldName, sameName } from './people.js';
import type { ProjectRecord, Projects } from './projects.js';
import { summarizeTrip, type Transfer } from './split.js';
import type { Expense, Member, Settlement, Trip, TripMember } from './types.js';
import { stableHash } from './whatsapp.js';

type Participant = { id: string } & Pick<TripMember, 'tripId' | 'name' | 'userId' | 'color'>;

const idFor = (prefix: string, ...madeOf: unknown[]): string =>
  `${prefix}-${stableHash(JSON.stringify(madeOf))}`;

/**
 * What puts somebody from the project on a ledger.
 *
 * Whoever comes back to a project, on a new phone or after having been taken
 * out by mistake, is a new member. On the ledger they are still who they were,
 * with all they owe, so that entry becomes theirs again. Not if there is more
 * than one it could be: being on the list twice is better than having somebody
 * else's debts. For the same reason the app asks first, because a newcomer can
 * have the same name.
 */
export function participantFor(
  tripId: string,
  person: Member,
  participants: readonly TripMember[],
  people: readonly Member[],
): Participant {
  const left = participants.filter(
    ({ userId, name }) => userId && !people.some(({ id }) => id === userId) && sameName(name, person.name),
  );
  return {
    id: left.length === 1 ? left[0]!.id : idFor('tm', tripId, person.id),
    tripId,
    // Nobody has to say what they are called before they need to.
    name: person.name || 'Me',
    userId: person.id,
    color: person.color,
  };
}

/** What puts a friend on a ledger who is not in the project, and only has a name. */
export function guestFor(
  tripId: string,
  name: string,
  participants: readonly TripMember[],
  color: string,
): Participant {
  const folded = foldName(name);
  const namesakes = participants.filter((participant) => foldName(participant.name) === folded).length;
  return { id: idFor('tm', tripId, folded, namesakes), tripId, name: name.trim(), userId: null, color };
}

/**
 * Put a new name on the ledgers of whoever holds this phone.
 *
 * People in a project go by what they are called there. The name on a ledger is
 * for when they have left, and for knowing them when they come back.
 */
export function renameOnLedgers(projects: Projects, projectId: string): void {
  const project = projects.get(projectId);
  if (!project) return;
  const { id: userId, name } = project.user;
  const mine = Object.values(project.entities.tripMembers).filter((entry) => entry.userId === userId);
  projects.edit(projectId, 'tripMembers', mine.map(({ id }) => ({ id, name })));
}

/**
 * Note down that a debt has been paid, unless it is not owed any more: the
 * question can have been on the screen for a while, and somebody else quicker.
 *
 * Two payments are the same one if nothing has happened between those two in
 * the meantime. That shows in the payments there are already, and in when the
 * payer's entry was last saved, which is what `deletePayment` changes.
 */
export function payDebt(
  projects: Projects,
  tripId: string,
  { fromMemberId, toMemberId, amountCents }: Transfer,
): boolean {
  const { id, entities } = projects.active;
  const onIt = <T>(records: Record<string, ProjectRecord>): T[] =>
    Object.values(records).filter((record) => record.tripId === tripId) as unknown as T[];

  const trip = entities.trips[tripId] as unknown as Trip | undefined;
  const payer = entities.tripMembers[fromMemberId];
  if (!trip || !payer) return false;

  const payments = onIt<Settlement>(entities.settlements);
  const { transfers } = summarizeTrip(
    onIt<TripMember>(entities.tripMembers),
    onIt<Expense>(entities.expenses),
    payments,
    trip.currency,
  );
  const owed = transfers.find((debt) => debt.fromMemberId === fromMemberId && debt.toMemberId === toMemberId);
  if (owed?.amountCents !== amountCents) return false;

  const earlier = payments
    .filter((payment) => payment.fromMemberId === fromMemberId && payment.toMemberId === toMemberId)
    .map((payment) => payment.id)
    .sort();
  projects.edit(id, 'settlements', [
    {
      id: idFor('st', tripId, fromMemberId, toMemberId, payer.updatedAt, earlier),
      tripId,
      fromMemberId,
      toMemberId,
      amountCents,
      settledAt: Date.now(),
      note: null,
    },
  ]);
  return true;
}

/**
 * Delete a payment, so that it is owed again and can be paid again.
 *
 * Whoever had paid is saved along with it, the same but for the time. Without
 * that the next payment would get the id of this one, and never reach the
 * others if the clock it is made by runs behind the one it was deleted by.
 */
export function deletePayment(projects: Projects, { id, fromMemberId }: Settlement): void {
  const project = projects.active;
  projects.edit(project.id, 'settlements', [], [id]);
  if (project.entities.tripMembers[fromMemberId]) projects.edit(project.id, 'tripMembers', [{ id: fromMemberId }]);
}
