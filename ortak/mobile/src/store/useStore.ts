/**
 * What the screens see.
 *
 * All the work is done by `Projects` (shared/src/projects.ts): holding
 * everything on this phone, saving it, and keeping shared projects in step. It
 * knows nothing about React, which is what lets it be tested with two of them
 * standing in for two phones. This file hands the project on screen to React
 * and adds what only matters on screen, which is mostly who has which colour.
 */

import { useMemo } from 'react';
import { create } from 'zustand';
import { Documents } from '../../../shared/src/documents.js';
import {
  Projects,
  emptyRecords,
  type Link,
  type Project,
  type ProjectRecord,
  type Records,
} from '../../../shared/src/projects.js';
import type { EntityKind, EventItem, Member } from '../../../shared/src/types.js';
import { DEFAULT_CALENDAR_SETTINGS, planHere } from '../../../shared/src/calendarWork.js';
import { colors, memberInk } from '../ui/theme.js';
import { newId } from '../util/id.js';
import { forgetLegacyState, phoneFiles, readLegacyState } from './files.js';

export interface StoreState {
  status: 'loading' | 'ready' | 'failed';

  /** The project on screen. */
  project: Project;
  /** Whoever owns this phone. The name is empty until it has been needed. */
  user: Member;
  /** Everyone in the project, each in their own ink. */
  members: Member[];
  /** Nobody else is in it, so there is nobody to say anything about. */
  alone: boolean;
  entities: Records;
  link: Link;

  /** Every project on this phone, Personal first. */
  projects: Project[];
  /** What this person is called, once they have said. */
  userName: string;
  closedHints: readonly string[];
  /** The phone would not save, usually because it is full. */
  saveFailed: boolean;
  /** Projects on this phone that could not be read. */
  unreadable: number;

  /** Create or change a record in the project on screen. */
  upsert: (kind: EntityKind, record: Partial<ProjectRecord> & { id: string }) => void;
  remove: (kind: EntityKind, id: string) => void;
}

export const projects = new Projects({
  documents: new Documents(phoneFiles),
  newId,
  onChange: () => useStore.setState(look()),
});

/**
 * Gives each member their ink by join order: coral first, teal second.
 *
 * Decided here rather than by a server, so both phones, and both the light and
 * the dark theme, agree on who is which colour.
 */
const inks = new WeakMap<Member[], Member[]>();
export function inked(members: Member[]): Member[] {
  const known = inks.get(members);
  if (known) return known;
  const order = [...members].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const result = members.map((member) => ({ ...member, color: memberInk(order.indexOf(member)) }));
  inks.set(members, result);
  return result;
}

/** The same array as before if there is nothing different in it. */
function unlessSame<T>(before: T[], after: T[]): T[] {
  return before.length === after.length && before.every((item, i) => item === after[i]) ? before : after;
}

function look(): Partial<StoreState> {
  const project = projects.active;
  return {
    project,
    user: project.user,
    members: inked(project.members),
    alone: project.members.length < 2,
    entities: project.entities,
    link: projects.link(project.id),
    projects: unlessSame(useStore.getState().projects, projects.all),
    userName: projects.userName,
    closedHints: projects.closedHints,
    saveFailed: projects.saveFailed,
    unreadable: projects.unreadable,
  };
}

/** Stands in until the phone's storage has been read. Never saved. */
const NOBODY: Member = { id: '', spaceId: '', name: '', color: '', createdAt: 0 };
const NOTHING_YET: Project = {
  id: '',
  name: '',
  personal: true,
  baseCurrency: 'EUR',
  createdAt: 0,
  user: NOBODY,
  members: [NOBODY],
  entities: emptyRecords(),
  pending: emptyRecords(),
  noteOrigins: {},
  share: null,
  phone: { settings: DEFAULT_CALENDAR_SETTINGS, calendarCopies: [], reminderCopies: [] },
};

export const useStore = create<StoreState>(() => ({
  status: 'loading',
  project: NOTHING_YET,
  user: NOBODY,
  members: NOTHING_YET.members,
  alone: true,
  entities: NOTHING_YET.entities,
  link: projects.link(''),
  projects: [],
  userName: '',
  closedHints: [],
  saveFailed: false,
  unreadable: 0,
  upsert: (kind, record) => projects.edit(projects.active.id, kind, [record]),
  remove: (kind, id) => projects.edit(projects.active.id, kind, [], [id]),
}));

/** Read what is on this phone. Can be called again if it did not work. */
export async function openStore(): Promise<void> {
  if (useStore.getState().status === 'ready') return;
  useStore.setState({ status: 'loading' });
  try {
    const legacy = await readLegacyState();
    await projects.open(legacy);
    useStore.setState({ status: 'ready' });
    // Saved in its new place, so the old copy can go.
    if (legacy && !projects.saveFailed) void forgetLegacyState().catch(() => undefined);
  } catch {
    useStore.setState({ status: 'failed' });
  }
}

// ---------------------------------------------------------------------------
// Reading it
// ---------------------------------------------------------------------------

/** The plans of a project, with whole days on their date in this phone's time zone. */
export const plansOf = ({ events }: Pick<Records, 'events'>): EventItem[] =>
  (Object.values(events) as unknown as EventItem[]).map(planHere);

/** Every record of one kind in the project on screen. */
export function useRecords<T>(kind: Exclude<EntityKind, 'events'>): T[] {
  const records = useStore((state) => state.entities[kind]);
  return useMemo(() => Object.values(records) as unknown as T[], [records]);
}

/** Every plan in it. */
export function usePlans(): EventItem[] {
  const events = useStore((state) => state.entities.events);
  return useMemo(() => plansOf({ events }), [events]);
}

export function memberName(state: Pick<StoreState, 'members'>, userId: string | null | undefined): string {
  return state.members.find((member) => member.id === userId)?.name ?? '';
}

export function memberColor(state: Pick<StoreState, 'members'>, userId: string | null | undefined): string {
  // Someone who is not a member, or nobody, is neutral rather than a third ink.
  return state.members.find((member) => member.id === userId)?.color ?? colors.neutral500;
}
