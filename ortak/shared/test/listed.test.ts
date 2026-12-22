import { describe, expect, it } from 'vitest';
import { listed } from '../src/listed.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Tuesday 22 December 2026, 10:05 in Berlin. */
const NOW = Date.UTC(2026, 11, 22, 9, 5);
const options = { now: NOW, utcOffsetMinutes: 60 };

describe('listed', () => {
  it('lets go of plans half a day after they are over', () => {
    const plan = (endsAt: number) => listed('events', { startsAt: endsAt - HOUR, endsAt, allDay: false }, options);
    expect(plan(NOW + 30 * DAY)).toEqual({ list: 'calendar' });
    expect(plan(NOW - 11 * HOUR)).toEqual({ list: 'calendar' });
    expect(plan(NOW - 13 * HOUR)).toBeNull();
  });

  it('knows which list a to-do is on', () => {
    const view = (task: object) => listed('tasks', { done: false, dueAt: null, deferAt: null, ...task }, options);
    expect(view({ dueAt: NOW - 3 * DAY })).toEqual({ list: 'todo', view: 'today' });
    expect(view({ dueAt: NOW + 21 * DAY })).toEqual({ list: 'todo', view: 'upcoming' });
    expect(view({})).toEqual({ list: 'todo', view: 'anytime' });
    expect(view({ deferAt: NOW + 120 * DAY })).toEqual({ list: 'todo', view: 'someday' });
    expect(view({ dueAt: NOW + 21 * DAY, done: true })).toEqual({ list: 'todo', view: 'logbook' });
  });

  it('has nothing to buy any more once a shop is finished', () => {
    expect(listed('shoppingItems', { checked: false, runId: null }, options)).toEqual({ list: 'shopping' });
    expect(listed('shoppingItems', { checked: true, runId: null }, options)).toEqual({ list: 'shopping' });
    expect(listed('shoppingItems', { checked: true, runId: 'run-1' }, options)).toBeNull();
  });
});
