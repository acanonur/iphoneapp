/**
 * Carrying records from one project to another.
 *
 * Mandalina begins as one person's calendar and lists. When they start a project
 * with someone else, some of what they have already written may belong there:
 * the holiday, the shopping, the flat hunt. This works out what "take my to-dos
 * along" means, record by record, and what has to change when a project that
 * only existed on this phone is shared.
 *
 * Records keep their ids. They have only ever existed on this phone, so the ids
 * cannot clash, and keeping them keeps every reference between records (an
 * expense and its ledger, a note and its plan) and every link to an entry in
 * the phone's own calendar.
 */

import { withinLimits } from './limits.js';
import type {
  Chore,
  EntityKind,
  EventItem,
  NoteItem,
  ShoppingItem,
  SyncFields,
  TaskItem,
  TripMember,
} from './types.js';

export type MoveGroup = 'plans' | 'todos' | 'shopping' | 'chores' | 'notes' | 'links' | 'ledgers';

/** In the order they are offered. */
export const MOVE_GROUPS: readonly MoveGroup[] = [
  'plans',
  'todos',
  'shopping',
  'chores',
  'notes',
  'links',
  'ledgers',
];

/** What a group is made of; the first kind is the one worth counting. */
const GROUP_KINDS: Record<MoveGroup, readonly EntityKind[]> = {
  plans: ['events'],
  todos: ['tasks'],
  shopping: ['shoppingItems'],
  chores: ['chores'],
  notes: ['notes'],
  links: ['links'],
  ledgers: ['trips', 'tripMembers', 'expenses', 'settlements'],
};

type Row = Record<string, unknown> & { id: string; deleted: boolean };
type Rows = Partial<Record<EntityKind, Row[]>>;
export type MovableEntities = Partial<Record<EntityKind, Record<string, Row>>>;

/** Whether a record is still ahead of its owner rather than behind them. */
function isCurrent(kind: EntityKind, row: Row, now: number): boolean {
  if (row.deleted) return false;
  switch (kind) {
    case 'events':
      return (row as unknown as EventItem).endsAt >= now;
    case 'tasks':
      return !(row as unknown as TaskItem).done;
    case 'shoppingItems':
      return !(row as unknown as ShoppingItem).runId;
    default:
      return true;
  }
}

function select(entities: MovableEntities, groups: readonly MoveGroup[], now: number): Rows {
  const rows: Rows = {};
  for (const group of groups) {
    for (const kind of GROUP_KINDS[group]) {
      const current = Object.values(entities[kind] ?? {}).filter((row) => isCurrent(kind, row, now));
      if (current.length > 0) rows[kind] = current;
    }
  }
  return rows;
}

/** How many things each group would take along. */
export function countMovable(entities: MovableEntities, now = Date.now()): Record<MoveGroup, number> {
  const counts = {} as Record<MoveGroup, number>;
  for (const group of MOVE_GROUPS) {
    counts[group] = select(entities, [group], now)[GROUP_KINDS[group][0]!]?.length ?? 0;
  }
  return counts;
}

export interface MoveIdentity {
  /** The person as the old project knew them. */
  from: { userId: string };
  /** The same person as a member of the new one. */
  to: { userId: string; name: string };
}

type CarriedRow = Row & Pick<SyncFields, 'createdBy'>;
export type CarriedRows = Partial<Record<EntityKind, CarriedRow[]>>;

function plansIn({ events = [] }: Rows): (id: string) => boolean {
  const ids = new Set(events.map((row) => row.id));
  return (id) => ids.has(id);
}

/**
 * Rewrite records for their new project.
 *
 * Everything that pointed at the person in the old project points at the same
 * person in the new one, so an assigned to-do stays theirs and a ledger still
 * knows which participant is them. `isThere` says whether the new project has
 * a certain plan.
 */
function carryOver(selected: Rows, { from, to }: MoveIdentity, isThere = plansIn(selected)): CarriedRows {
  const person = (id: unknown): unknown => (id === from.userId ? to.userId : id);

  const translate = (kind: EntityKind, row: Row): Row => {
    switch (kind) {
      case 'tasks': {
        const task = row as unknown as TaskItem;
        return { ...row, assigneeId: person(task.assigneeId), doneBy: person(task.doneBy) };
      }
      case 'shoppingItems':
        return { ...row, checkedBy: person((row as unknown as ShoppingItem).checkedBy) };
      case 'chores': {
        const chore = row as unknown as Chore;
        return {
          ...row,
          assigneeId: person(chore.assigneeId),
          history: chore.history.map((entry) => ({ ...entry, by: person(entry.by) })),
        };
      }
      case 'notes': {
        const note = row as unknown as NoteItem;
        // A note attached to a plan that is not coming along would point at
        // something the other project has never heard of.
        const attached = note.linkedEventId && isThere(note.linkedEventId);
        return { ...row, linkedEventId: attached ? note.linkedEventId : null };
      }
      case 'tripMembers': {
        const member = row as unknown as TripMember;
        if (member.userId !== from.userId) return row;
        // Until they have said what they are called, whatever stands there is better.
        return { ...row, userId: to.userId, name: to.name || member.name };
      }
      default:
        return row;
    }
  };

  const out: CarriedRows = {};
  for (const [kind, rows] of Object.entries(selected) as [EntityKind, Row[]][]) {
    out[kind] = rows.map((row) => {
      // Where it was in the old project's history means nothing in the new one.
      const { rev: _rev, spaceId: _spaceId, ...kept } = translate(kind, row);
      return withinLimits(kind, { ...kept, createdBy: to.userId } as CarriedRow);
    });
  }
  return out;
}

/**
 * What goes along when a new project starts, ready to be saved there.
 *
 * Only what is still ahead moves. Finished to-dos, past plans and old shopping
 * stay where they were: nobody means to publish their history by sharing a
 * list. `countMovable` counts with the same rule, so what a choice promises is
 * exactly what goes.
 */
export function recordsToMove(
  entities: MovableEntities,
  groups: readonly MoveGroup[],
  identity: MoveIdentity,
  now = Date.now(),
): CarriedRows {
  return carryOver(select(entities, groups, now), identity);
}

/**
 * Everything there is, for a project that is about to be shared as a whole.
 *
 * Except for busy times. Those are not part of a project but about the people
 * in it, and each phone publishes its own person's.
 */
export function recordsToShare(entities: MovableEntities, identity: MoveIdentity): CarriedRows {
  return carryOver(everythingIn(entities), identity);
}

/** The same for what somebody still has of their own who is back in a project. */
export function recordsToResend(theirs: MovableEntities, identity: MoveIdentity): CarriedRows {
  return carryOver(everythingIn(theirs), identity, () => true);
}

function everythingIn(entities: MovableEntities): Rows {
  const everything: Rows = {};
  for (const [kind, rows] of Object.entries(entities) as [EntityKind, Record<string, Row>][]) {
    if (kind === 'busyBlocks') continue;
    const live = Object.values(rows).filter((row) => !row.deleted);
    if (live.length > 0) everything[kind] = live;
  }
  return everything;
}
