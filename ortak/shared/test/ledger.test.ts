import { beforeEach, describe, expect, it } from 'vitest';
import { Documents } from '../src/documents.js';
import { deletePayment, guestFor, participantFor, payDebt } from '../src/ledger.js';
import { Projects } from '../src/projects.js';
import { summarizeTrip } from '../src/split.js';
import type { Expense, Member, Settlement, TripMember } from '../src/types.js';
import { Folder } from './folder.js';

/**
 * What one phone writes. That two of them come to the same is tested against
 * the real servers; see phonesContract.ts in the server's tests.
 */

const person = (id: string, name: string): Member => ({ id, name, spaceId: 's', color: '#111', createdAt: 0 });
const participant = (id: string, name: string, userId: string | null = null): TripMember => ({
  id, name, userId, tripId: 't1', color: null, spaceId: 's', rev: 1, updatedAt: 0, deleted: false, createdBy: 'ada',
});

describe('putting somebody on a ledger', () => {
  const ada = person('ada', 'Ada');

  it('gives them the same entry on every phone, and everybody their own', () => {
    const eva = person('eva', 'Eva');
    const onIt = [participant('a', 'Ada', 'ada')];
    const entry = participantFor('t1', eva, onIt, [ada, eva]);
    expect(entry).toMatchObject({ tripId: 't1', name: 'Eva', userId: 'eva' });
    expect(entry.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(participantFor('t1', eva, [...onIt], [eva, ada])).toEqual(entry);
    expect(participantFor('t2', eva, [], [ada, eva]).id).not.toBe(entry.id);
    expect(participantFor('t1', person('eva2', 'Eva'), onIt, [ada, eva]).id).not.toBe(entry.id);
  });

  it('knows somebody who comes back', () => {
    const back = person('new', ' deníz');
    const onIt = [participant('a', 'Ada', 'ada'), participant('d', 'Deniz', 'old'), participant('m', 'Mia', 'gone')];
    expect(participantFor('t1', back, onIt, [ada, back])).toMatchObject({ id: 'd', userId: 'new', name: ' deníz' });
  });

  it('keeps two people of the same name apart while both are in the project', () => {
    const [one, two] = [person('cem1', 'Cem'), person('cem2', 'Cem')];
    const onIt = [participant('c', 'Cem', 'cem1')];
    expect(participantFor('t1', two, onIt, [one, two]).id).not.toBe('c');
  });

  it('gives nobody an entry that could be somebody else’s', () => {
    const back = person('new', 'Cem');
    const others = [participant('c1', 'Cem', 'old1'), participant('c2', 'Cem', 'old2')];
    expect(['c1', 'c2']).not.toContain(participantFor('t1', back, others, [ada, back]).id);
    // Nor that of a friend who was never in the project.
    expect(participantFor('t1', back, [participant('c', 'Cem')], [ada, back]).id).not.toBe('c');
    // Nor because neither has a name.
    expect(participantFor('t1', person('new', ''), [participant('x', '', 'old')], [ada]).id).not.toBe('x');
  });

  it('takes a friend added on two phones for one, and two friends for two', () => {
    const tom = guestFor('t1', ' Tom ', [], '#222');
    expect(tom).toMatchObject({ tripId: 't1', name: 'Tom', userId: null, color: '#222' });
    expect(guestFor('t1', 'tom', [], '#333').id).toBe(tom.id);
    expect(guestFor('t1', 'Tim', [], '#222').id).not.toBe(tom.id);
    expect(guestFor('t2', 'Tom', [], '#222').id).not.toBe(tom.id);
    // Typed in again with the first one in view, it is another Tom.
    expect(guestFor('t1', 'Tom', [participant(tom.id, 'Tom')], '#222').id).not.toBe(tom.id);
  });
});

describe('paying a debt', () => {
  let phone: Projects;

  const all = <T,>(kind: 'tripMembers' | 'expenses' | 'settlements') =>
    Object.values(phone.active.entities[kind]) as unknown as T[];
  const payments = () => all<Settlement>('settlements');
  const debts = () => summarizeTrip(all<TripMember>('tripMembers'), all<Expense>('expenses'), payments(), 'EUR').transfers;
  const spend = (id: string, paidBy: string, amountCents: number) =>
    phone.edit(phone.active.id, 'expenses', [
      {
        id, tripId: 't1', description: id, amountCents, currency: 'EUR', rateToTrip: 1, paidBy, spentAt: 1,
        splitMode: 'equal', splits: [{ memberId: 'a' }, { memberId: 'd' }],
      },
    ]);
  const pay = () => payDebt(phone, 't1', debts()[0]!);

  beforeEach(async () => {
    let nextId = 0;
    phone = new Projects({ documents: new Documents(new Folder()), newId: (prefix = 'id') => `${prefix}-${++nextId}` });
    await phone.open();
    phone.edit(phone.active.id, 'trips', [{ id: 't1', name: 'Everyday', currency: 'EUR' }]);
    phone.edit(phone.active.id, 'tripMembers', [
      { id: 'a', tripId: 't1', name: 'Ada', userId: 'ada' },
      { id: 'd', tripId: 't1', name: 'Deniz', userId: null },
    ]);
    spend('rent', 'a', 10_000);
  });

  it('settles it', () => {
    expect(debts()).toEqual([{ fromMemberId: 'd', toMemberId: 'a', amountCents: 5000 }]);
    expect(pay()).toBe(true);
    expect(debts()).toEqual([]);
    expect(payments()).toMatchObject([{ tripId: 't1', fromMemberId: 'd', toMemberId: 'a', amountCents: 5000, note: null }]);
    expect(payments()[0]!.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  it('writes nothing if it is not owed any more', () => {
    const asked = debts()[0]!;
    expect(payDebt(phone, 't1', asked)).toBe(true);
    expect(payDebt(phone, 't1', asked)).toBe(false);
    expect(payments()).toHaveLength(1);
  });

  it('writes nothing if it is not that much any more, or the ledger is gone', () => {
    const asked = debts()[0]!;
    spend('milk', 'd', 1000);
    expect(payDebt(phone, 't1', asked)).toBe(false);
    phone.edit(phone.active.id, 'trips', [], ['t1']);
    expect(payDebt(phone, 't1', debts()[0]!)).toBe(false);
    expect(payments()).toEqual([]);
  });

  it('can be done again for the next one, of the same amount too', () => {
    pay();
    spend('rent again', 'a', 10_000);
    expect(pay()).toBe(true);
    expect(payments()).toHaveLength(2);
    expect(debts()).toEqual([]);

    // Without the first of two equal ones, the third is still not the second.
    deletePayment(phone, payments()[0]!);
    expect(pay()).toBe(true);
    expect(payments()).toHaveLength(2);
    expect(debts()).toEqual([]);
  });

  it('can be done again after having been deleted, with an id that was never used', () => {
    const used = new Set<string>();
    for (let i = 0; i < 3; i++) {
      expect(pay()).toBe(true);
      used.add(payments()[0]!.id);
      deletePayment(phone, payments()[0]!);
      expect(payments()).toEqual([]);
      expect(debts()).toHaveLength(1);
    }
    expect(used.size).toBe(3);
  });

  it('leaves whoever had paid as they were', () => {
    const before = phone.active.entities.tripMembers.d!;
    pay();
    deletePayment(phone, payments()[0]!);
    const after = phone.active.entities.tripMembers.d!;
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt);
    expect({ ...after, updatedAt: 0 }).toEqual({ ...before, updatedAt: 0 });
  });
});
