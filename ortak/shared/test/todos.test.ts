import { describe, expect, it } from 'vitest';
import { bucketFor } from '../src/planning.js';
import { dueOn, hasHour, readDatedTodo } from '../src/todos.js';

/** Clocks go forward on 29 March 2026 and back on 25 October. */
const berlin = (at: number) => (at >= Date.UTC(2026, 2, 29, 1) && at < Date.UTC(2026, 9, 25, 1) ? 120 : 60);
/** Tuesday 22 December 2026, 10:05 in Berlin. */
const NOW = Date.UTC(2026, 11, 22, 9, 5);

const read = (text: string) => readDatedTodo(text, { now: NOW, utcOffsetMinutes: berlin });
const clock = (at: number, offset = berlin(at)) => new Date(at + offset * 60_000).toISOString().slice(0, 19);

describe('readDatedTodo', () => {
  it('keeps the place, and the hour', () => {
    const todo = read('collect Mia friday 4pm @ Lindenstr. 12')!;
    expect(todo).toMatchObject({ title: 'collect Mia', notes: '@ Lindenstr. 12' });
    expect(clock(todo.dueAt)).toBe('2026-12-25T16:00:00');
    expect(hasHour(todo.dueAt, berlin)).toBe(true);

    expect(read('pick up parcel friday at DHL')).toMatchObject({ title: 'pick up parcel', notes: 'at DHL' });
    expect(read('Paket abholen Freitag bei DHL')).toMatchObject({ title: 'Paket abholen', notes: 'bei DHL' });
  });

  it('keeps until when and how long, which a to-do cannot be due', () => {
    expect(read('wait for the plumber friday 8-12 @ Home')).toMatchObject({
      title: 'wait for the plumber',
      notes: '8-12\n@ Home',
    });
    expect(read('study tomorrow 9am for 2 hours')).toMatchObject({ title: 'study', notes: 'for 2 hours' });
  });

  it('adds no notes where there is nothing to keep', () => {
    expect(read('call the landlord tomorrow 3pm')).toMatchObject({ title: 'call the landlord', notes: null });
  });

  it('is due before midnight, not on the next day', () => {
    expect(clock(read('hand in the essay friday midnight')!.dueAt)).toBe('2026-12-25T23:59:00');
    expect(clock(read('Steuer Freitag 24:00')!.dueAt)).toBe('2026-12-25T23:59:00');
  });

  it('leaves what says no day as it was typed', () => {
    expect(read('buy stamps at the post office')).toBeNull();
  });

  it('tells nine o’clock that was typed from a day without an hour', () => {
    for (const text of ['dentist friday 9am', 'dentist friday 9:00', 'Zahnarzt Freitag 9 Uhr']) {
      const { dueAt } = read(text)!;
      expect(clock(dueAt)).toBe('2026-12-25T09:00:00');
      expect(hasHour(dueAt, berlin)).toBe(true);
    }
    const { dueAt } = read('dentist friday')!;
    expect(clock(dueAt)).toMatch(/^2026-12-25T09:00/);
    expect(hasHour(dueAt, berlin)).toBe(false);
  });
});

describe('dueOn', () => {
  it('is the morning of that day, also when the clocks change', () => {
    for (const day of [Date.UTC(2026, 2, 28, 12), Date.UTC(2026, 2, 29, 12), Date.UTC(2026, 9, 25, 12)]) {
      const due = dueOn(day, berlin);
      expect(clock(due)).toBe(`${clock(day).slice(0, 10)}T09:00:01`);
      expect(hasHour(due, berlin)).toBe(false);
    }
  });

  it('keeps the hour of a to-do that moves to another day', () => {
    const at3 = read('call the landlord tomorrow 3pm')!.dueAt;
    const later = dueOn(Date.UTC(2027, 2, 29, 12), berlin, at3);
    expect(clock(later)).toBe('2027-03-29T15:00:00');
    expect(hasHour(dueOn(NOW, berlin, dueOn(NOW, berlin)), berlin)).toBe(false);
  });
});

describe('hasHour', () => {
  it('says the same in every time zone', () => {
    const day = dueOn(NOW, berlin);
    const hour = read('call the landlord tomorrow 3pm')!.dueAt;
    // Los Angeles, London, Istanbul, Kolkata, Kathmandu, Auckland.
    for (const offset of [-480, 0, 180, 330, 345, 780]) {
      expect(hasHour(day, offset)).toBe(false);
      expect(hasHour(hour, offset)).toBe(true);
    }
  });

  it('takes midnight for a whole day', () => {
    expect(hasHour(Date.UTC(2026, 11, 24, 23), berlin)).toBe(false);
  });

  it('changes nothing about the list a to-do is in', () => {
    const task = { id: 't', title: 't', done: false, dueAt: dueOn(NOW, berlin) };
    expect(bucketFor(task, { now: NOW, utcOffsetMinutes: berlin })).toBe('today');
    expect(bucketFor(task, { now: NOW - 24 * 3600_000, utcOffsetMinutes: berlin })).toBe('upcoming');
  });
});
