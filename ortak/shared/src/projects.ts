/**
 * Everything one phone holds, project by project.
 *
 * Mandalina starts as one person's calendar and lists: a project called Personal
 * that is there from the first second, lives on the phone and is never shared.
 * Other projects can be started next to it. They live on the phone too, until
 * somebody is invited; from then on a server passes changes along.
 *
 * Whether a project is shared or not, screens read and write it the same way.
 * Every edit lands here at once and is saved to the phone. If the project is
 * shared, the edit is also queued, and the queue is worked off whenever there
 * is a connection. That order matters in the places this app gets used most, a
 * supermarket basement and a holiday abroad.
 *
 * Nothing in here knows about React or about iOS, so it can be tested as it is,
 * with two of these standing in for two phones.
 */

import {
  DEFAULT_CALENDAR_SETTINGS,
  type CalendarSettings,
  type DeviceCopy,
} from './calendarWork.js';
import { PhoneArchive, ServerArchive, type ChatArchive } from './chatArchive.js';
import {
  ApiError,
  ProjectClient,
  type PullAnswer,
  type PushAnswer,
  type Session,
  type SpaceInfo,
} from './client.js';
import type { Documents } from './documents.js';
import { normaliseInviteCode, normaliseServerUrl } from './invite.js';
import { withinLimits } from './limits.js';
import { commonText, mergeText, mergeValue } from './mergeText.js';
import { recordsToMove, recordsToResend, recordsToShare, type CarriedRows, type MoveGroup } from './transfer.js';
import { ENTITY_KINDS, type EntityKind, type Member, type PresenceEntry } from './types.js';

/** The kinds a project is made of. Chats are kept apart; see chatArchive.ts. */
export const PROJECT_KINDS: readonly EntityKind[] = ENTITY_KINDS.filter((kind) => kind !== 'archiveMessages');

export interface ProjectRecord {
  id: string;
  updatedAt: number;
  deleted: boolean;
  createdBy?: string;
  [field: string]: unknown;
}

export type Records = Record<EntityKind, Record<string, ProjectRecord>>;

/** How a project reaches the other people in it. */
export interface Share {
  serverUrl: string;
  token: string;
  spaceId: string;
  inviteCode: string;
  /** What the server can do beyond sharing; null when it is too old to say. */
  features: readonly string[] | null;
  /** How far this phone has caught up. */
  rev: number;
  /** How far the server was when it last took something from here, until this phone has caught up with that. */
  heard?: number;
  /**
   * If the server was put back from a backup: how far that went. This phone
   * has seen all of it before.
   */
  backupRev?: number;
  /** What the others will not get to see, in words, until it has been read. */
  refused?: string | null;
}

/** What this phone does with a project's plans and to-dos. Never leaves it. */
export interface OnThisPhone {
  settings: CalendarSettings;
  /** Entries this phone has written into its own calendar. */
  calendarCopies: DeviceCopy[];
  /** Reminders this phone has made from to-dos. */
  reminderCopies: DeviceCopy[];
  /** Since when not all of the calendars are there that say when this person is busy. */
  missedSince?: number | null;
}

export interface Project {
  /** Only meaningful on this phone, and stays the same when it is shared. */
  id: string;
  name: string;
  personal: boolean;
  baseCurrency: string;
  createdAt: number;
  /** Whoever owns this phone, as this project knows them. */
  user: Member;
  /** Everyone in it, `user` included. */
  members: Member[];
  entities: Records;
  /** Changes the server has not confirmed. Always empty while not shared. */
  pending: Records;
  /**
   * For each note in `pending`, the version of it at the server that was
   * changed. What other people have done to it in the meantime can be told
   * apart from what was done here with its help, and both be kept. For a new
   * note, that is the version that was sent first.
   */
  noteOrigins: Record<string, ProjectRecord>;
  /** Null while the project exists on this phone only. */
  share: Share | null;
  phone: OnThisPhone;
}

/** How things stand with a shared project right now. Not saved. */
export interface Link {
  online: boolean;
  /** Not online, and not for want of a connection: the server has a problem. */
  outage: boolean;
  lastSyncAt: number | null;
  /** Something the person should know about, in words. */
  problem: string | null;
  /** The server does not know this phone any more: taken out, or project gone. */
  shutOut: boolean;
  presence: PresenceEntry[];
}

/** What the app remembers about itself rather than about a project. */
interface AppMemory {
  activeId: string | null;
  /** Filled in wherever a name is asked for, so it is only typed once. */
  userName: string;
  /** Hints the person has closed. */
  closedHints: string[];
  /** What was asked of a server without getting an answer; see `once`. */
  attempts: Record<string, string>;
  /** What the calendars and lists in use are called, by their ids on this phone. */
  placeNames: Record<string, string>;
}

/** What the app saved before it could hold more than one project. */
export interface LegacyState {
  serverUrl?: string;
  token?: string | null;
  user?: Member | null;
  space?: SpaceInfo | null;
  members?: Member[];
  entities?: Partial<Records>;
  pending?: Partial<Records>;
  settings?: Partial<CalendarSettings> & { autoMirror?: boolean };
  /** To-do id → the reminder made from it. */
  reminders?: Record<string, string>;
}

export interface ProjectsOptions {
  documents: Documents;
  newId: (prefix?: string) => string;
  /** Called after every change, however small. */
  onChange?: () => void;
  connect?: (serverUrl: string, token: string | null) => ProjectClient;
  saveDelayMs?: number;
  syncDelayMs?: number;
}

const FORMAT = 1;
const APP_DOCUMENT = 'app';
const PROJECT_PREFIX = 'project-';
const NAME_MAX = 100;

const SAVE_DELAY_MS = 400;
const SYNC_DELAY_MS = 600;
/** How soon to try again when the phone would not save. */
const SAVE_RETRY_MS = 5_000;

/** How often a round goes back and forth before it leaves the rest to the next one. */
const MOST_TRIES = 5;

/** What goes into one request, so a big project moves in steps that arrive. */
const BATCH_ROWS = 400;
const BATCH_CHARS = 400_000;

const NEW_LINK: Link = {
  online: true,
  outage: false,
  lastSyncAt: null,
  problem: null,
  shutOut: false,
  presence: [],
};

// ---------------------------------------------------------------------------
// Working on one project
// ---------------------------------------------------------------------------

export function emptyRecords(): Records {
  return Object.fromEntries(ENTITY_KINDS.map((kind) => [kind, {}])) as Records;
}

function keyed(rows: CarriedRows): Records {
  const records = emptyRecords();
  for (const [kind, list] of Object.entries(rows) as [EntityKind, ProjectRecord[]][]) {
    records[kind] = Object.fromEntries(list.map((row) => [row.id, row]));
  }
  return records;
}

export function isShared(project: Project): project is Project & { share: Share } {
  return project.share !== null;
}

export function pendingCount(project: Project): number {
  return PROJECT_KINDS.reduce((sum, kind) => sum + Object.keys(project.pending[kind]).length, 0);
}

/**
 * The stamp for an edit made now.
 *
 * It decides conflicts, so it is the moment the person acted. But it is always
 * later than the version they were looking at, even if that came from a phone
 * whose clock runs ahead: an edit made on purpose must never lose to what it
 * was replacing.
 */
function stamp(before: ProjectRecord | undefined): number {
  return Math.max(Date.now(), (before?.updatedAt ?? 0) + 1);
}

function withEdits(
  project: Project,
  kind: EntityKind,
  rows: readonly (Partial<ProjectRecord> & { id: string })[],
  gone: readonly string[],
): Project {
  const live = { ...project.entities[kind] };
  const queue = { ...project.pending[kind] };
  const noteOrigins = { ...project.noteOrigins };

  for (const row of rows) {
    const before = live[row.id];
    const next: ProjectRecord = {
      createdBy: project.user.id,
      ...before,
      ...withinLimits(kind, row),
      updatedAt: stamp(before ?? queue[row.id]),
      deleted: false,
    };
    live[row.id] = next;
    if (!project.share) continue;
    if (kind === 'notes' && before && !queue[row.id]) noteOrigins[row.id] = before;
    queue[row.id] = next;
  }

  for (const id of gone) {
    const before = live[id];
    if (!before) continue;
    delete live[id];
    if (!project.share) continue;
    if (kind === 'notes' && !queue[id]) noteOrigins[id] = before;
    // A tombstone, so the other phones hear about it. It carries no content.
    queue[id] = { id, updatedAt: stamp(before), deleted: true };
  }

  return {
    ...project,
    entities: { ...project.entities, [kind]: live },
    pending: { ...project.pending, [kind]: queue },
    noteOrigins,
  };
}

interface Batch {
  changes: Partial<Record<EntityKind, ProjectRecord[]>>;
  /** What each row looked like when it was sent, by its stamp. */
  sent: Map<string, number>;
}

/** Whether no server has ever told this phone of a record. */
const isNew = (row: ProjectRecord): boolean => row.rev === undefined && !row.deleted;

/** Further than a server's count gets between two questions, whatever is going on. */
const WAY_PAST = 100_000;

/**
 * Remember how far the server is, for the question that comes next.
 *
 * Whatever a server takes moves its count on. If it has not even got past what
 * this phone had seen before, it was put back from a backup, and does not know:
 * what tells it is a phone that has heard of more than there is, and by now
 * others may have made up for the difference. So this one says it has heard of
 * a lot more.
 */
function withRevision(project: Project, answer: PushAnswer): Project {
  const { share } = project;
  if (!share) return project;
  const before = Math.max(share.rev, share.heard ?? 0);
  const least = Object.keys(answer.applied).length > 0 ? 1 : 0;
  const heard = answer.rev >= before + least ? answer.rev : before + WAY_PAST;
  return { ...project, share: { ...share, heard } };
}

/** In place of the revision of what a server no longer knows, since it was put back from a backup. */
const LOST = -1;
const isLost = (row: ProjectRecord | undefined): boolean => row?.rev === LOST;

/** The next changes to send, except for notes that have to wait for the next answer. */
function nextBatch(project: Project, waiting: ReadonlyMap<string, unknown>): Batch | null {
  const batch: Batch = { changes: {}, sent: new Map() };
  let chars = 0;

  for (const kind of PROJECT_KINDS) {
    for (const row of Object.values(project.pending[kind])) {
      if (kind === 'notes' && waiting.has(row.id)) continue;
      const size = JSON.stringify(row).length;
      const full = batch.sent.size >= BATCH_ROWS || chars + size > BATCH_CHARS;
      if (full && batch.sent.size > 0) return batch;
      const first = isNew(row) || isLost(row) ? row : undefined;
      const origin = kind === 'notes' ? (project.noteOrigins[row.id] ?? first) : undefined;
      (batch.changes[kind] ??= []).push(origin ? { ...row, basedOn: origin.updatedAt } : row);
      batch.sent.set(`${kind}:${row.id}`, row.updatedAt);
      chars += size;
    }
  }
  return batch.sent.size > 0 ? batch : null;
}

/**
 * Remember the new notes in a batch the way they are being sent. If no answer
 * comes, those are the versions others may have found and gone on writing in.
 */
function withFirstVersions(project: Project, batch: Batch): Project {
  const first = (batch.changes.notes ?? []).filter((note) => isNew(note) && !project.noteOrigins[note.id]);
  if (first.length === 0) return project;
  const noteOrigins = { ...project.noteOrigins, ...Object.fromEntries(first.map((note) => [note.id, note])) };
  return { ...project, noteOrigins };
}

/**
 * Take a batch the server has dealt with out of the queue.
 *
 * All of it, whether it was accepted, outdated or refused: sending any of it
 * again would get the same answer. Except for rows that were edited again while
 * the request was on its way, because that newer version has not been sent, and
 * for notes that somebody else has changed as well.
 *
 * What was accepted has a revision from then on. Should the server be put back
 * from a backup before this phone gets to fetch it, that says what is missing.
 */
function withoutBatch(project: Project, batch: Batch, answer: PushAnswer): Project {
  const entities = { ...project.entities };
  const pending = { ...project.pending };
  const noteOrigins = { ...project.noteOrigins };
  const { rev } = answer;

  for (const [kind, rows] of Object.entries(batch.changes) as [EntityKind, ProjectRecord[]][]) {
    const live = { ...entities[kind] };
    const queue = { ...pending[kind] };
    for (const row of rows) {
      const { id } = row;
      if (answer.conflicts?.[kind]?.includes(id)) continue;
      const isTaken = answer.applied[kind]?.includes(id) ?? false;
      // Or it was the first time already, only that no answer came.
      const isThere = isTaken || (answer.stale[kind]?.includes(id) ?? false);
      if (isThere && live[id]) live[id] = { ...live[id], rev };
      if (queue[id]?.updatedAt === batch.sent.get(`${kind}:${id}`)) {
        delete queue[id];
        if (kind === 'notes') delete noteOrigins[id];
      } else if (isTaken) {
        if (queue[id]) queue[id] = { ...queue[id], rev };
        // The newer version was made from the one that is there now.
        if (kind === 'notes') noteOrigins[id] = { ...row, rev };
      }
    }
    entities[kind] = live;
    pending[kind] = queue;
  }
  return { ...project, entities, pending, noteOrigins };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The versions of notes that were sent, for as long as nobody knows whether they have arrived. */
class SentNotes {
  private readonly versions = new Map<string, ProjectRecord[]>();

  add(note: ProjectRecord): void {
    this.versions.set(note.id, [...(this.versions.get(note.id) ?? []), note]);
  }

  /** Whether what the server has is what was sent from here. */
  includes(note: ProjectRecord): boolean {
    const isIt = (sent: ProjectRecord): boolean =>
      sent.updatedAt === note.updatedAt && ['body', ...Object.keys(BLANK_NOTE)].every((field) => same(sent[field], note[field]));
    return this.versions.get(note.id)?.some(isIt) ?? false;
  }

  /**
   * What somebody else has made `theirs` from: `origin`, but a title or a pin
   * that was sent from here since and is in theirs has arrived there, even if
   * no answer has. Lines are not that telling: they can have the same one.
   */
  baseOf(origin: ProjectRecord | undefined, theirs: ProjectRecord): ProjectRecord | undefined {
    if (!origin) return origin;
    const sent = (this.versions.get(theirs.id) ?? []).filter((version) => version.basedOn === origin.updatedAt);
    const arrived = Object.keys(BLANK_NOTE).filter((field) => sent.some((version) => same(version[field], theirs[field])));
    return { ...origin, ...Object.fromEntries(arrived.map((field) => [field, theirs[field]])) };
  }
}

/** Which lines of the notes were written on this phone, as long as the app has been running. */
class OwnLines {
  private readonly lines = new Map<string, Set<string>>();

  add(note: string, before: string, after: string): void {
    const known = new Set(before.split('\n'));
    const own = this.lines.get(note) ?? new Set();
    for (const line of after.split('\n')) if (!known.has(line)) own.add(line);
    this.lines.set(note, own);
  }

  includes(note: string, line: string): boolean {
    return this.lines.get(note)?.has(line) ?? false;
  }
}

/** What there is only one of in a note, in contrast to the lines of its text, and how it begins. */
const BLANK_NOTE: Readonly<Record<string, unknown>> = {
  title: '',
  tags: [],
  pinned: false,
  exportedAt: null,
  linkedEventId: null,
};

/**
 * A note that was changed here and by somebody else, with both of their changes
 * in it. Null if there is nothing in ours that they do not have.
 */
function withBothChanges(
  origin: ProjectRecord | undefined,
  ours: ProjectRecord,
  theirs: ProjectRecord,
  ownLines: OwnLines,
): ProjectRecord | null {
  const both: ProjectRecord = { ...theirs };
  const [later, earlier] = ours.updatedAt > theirs.updatedAt ? [ours, theirs] : [theirs, ours];
  for (const [field, blank] of Object.entries(BLANK_NOTE)) {
    both[field] = mergeValue(origin?.[field] ?? blank, later[field] ?? blank, earlier[field] ?? blank);
  }
  const [here, there] = [String(ours.body ?? ''), String(theirs.body ?? '')];
  const before = origin ? String(origin.body ?? '') : commonText(here, there);
  both.body = mergeText(before, here, there, (line) => ownLines.includes(ours.id, line));
  if (same(both, theirs)) return null;
  // Later than both, because others may know either of them by when it was written.
  return { ...withinLimits('notes', both), updatedAt: Math.max(ours.updatedAt, theirs.updatedAt) + 1 };
}

/**
 * Whether a note is gone that one person has deleted and another has changed.
 *
 * The later of the two counts, as it does everywhere else. But nobody deletes
 * words they have not seen: with new ones in it, a note stays.
 */
function isGone(origin: ProjectRecord | undefined, deleted: ProjectRecord, changed: ProjectRecord): boolean {
  const hasNewWords = origin && !same([origin.title, origin.body], [changed.title, changed.body]);
  return !hasNewWords && deleted.updatedAt > changed.updatedAt;
}

/**
 * What is left to send of a note that was changed or deleted here, now that
 * there is news of it. Null if that is all there is to it.
 */
function afterNews(
  origin: ProjectRecord | undefined,
  ours: ProjectRecord,
  theirs: ProjectRecord,
  ownLines: OwnLines,
): ProjectRecord | null {
  if (ours.deleted) return !theirs.deleted && isGone(origin, ours, theirs) ? ours : null;
  if (theirs.deleted) {
    if (isGone(origin, theirs, ours)) return null;
    return { ...ours, rev: theirs.rev, updatedAt: Math.max(ours.updatedAt, theirs.updatedAt + 1) };
  }
  // What is older than that cannot have been made from it.
  const from = origin && origin.updatedAt <= theirs.updatedAt ? origin : undefined;
  return withBothChanges(from, ours, theirs, ownLines);
}

/** The kinds of records that are in a ledger, and gone when it is. */
const IN_A_LEDGER: readonly EntityKind[] = ['tripMembers', 'expenses', 'settlements'];

/** Apply news from the server. Returns the same object if there was none. */
function withNews(
  project: Project & { share: Share },
  answer: PullAnswer,
  unanswered: SentNotes,
  ownLines: OwnLines,
): Project {
  let next: Project & { share: Share } = project;
  const isInBackup = (row: ProjectRecord): boolean => Number(row.rev) <= (project.share.backupRev ?? 0);

  for (const kind of PROJECT_KINDS) {
    const rows = answer.changes[kind];
    if (!rows?.length) continue;
    const live = { ...next.entities[kind] };
    const queue = { ...next.pending[kind] };
    const noteOrigins = { ...next.noteOrigins };
    for (const row of rows as ProjectRecord[]) {
      const ours = queue[row.id] ?? (isLost(live[row.id]) ? live[row.id] : undefined);
      const isOurs = kind === 'notes' && unanswered.includes(row);
      const hasArrived = isOurs && ours?.updatedAt === row.updatedAt;
      if (kind === 'notes' && ours && !hasArrived) {
        const origin = isOurs ? row : unanswered.baseOf(noteOrigins[row.id], row);
        // What was in the backup has been here before, so ours was made from it.
        // Whoever has written anything else may not have known what was lost,
        // and a server that was not told may take that for a part of the backup.
        const wasHere = isInBackup(row) && row.updatedAt < (origin ?? ours).updatedAt;
        const left =
          (isLost(ours) || isLost(origin)) && wasHere
            ? ours
            : afterNews(isLost(origin) && !ours.deleted ? undefined : origin, ours, row, ownLines);
        if (left) {
          queue[row.id] = left;
          if (!left.deleted) live[row.id] = left;
          // Deleted or not, what they have in common is what was in it before.
          noteOrigins[row.id] = row.deleted ? { ...row, ...origin, updatedAt: row.updatedAt } : row;
          continue;
        }
      } else if (ours && ours.updatedAt > row.updatedAt) {
        // Edited here while the answer was on its way. The server settles such
        // things by the later stamp, so this has to come to the same conclusion.
        queue[row.id] = ours;
        continue;
      }
      delete queue[row.id];
      if (kind === 'notes') delete noteOrigins[row.id];

      if (row.deleted) delete live[row.id];
      else live[row.id] = row;
    }
    next = {
      ...next,
      entities: { ...next.entities, [kind]: live },
      pending: { ...next.pending, [kind]: queue },
      noteOrigins,
    };
  }

  const ledgers = (answer.changes.trips ?? []).filter((row) => row.deleted).map((row) => row.id);
  if (ledgers.length > 0) next = withoutLedgers(next, ledgers);

  const share: Share = {
    ...project.share,
    rev: answer.rev,
    heard: answer.more ? project.share.heard : undefined,
    inviteCode: answer.space?.inviteCode ?? project.share.inviteCode,
    features: answer.features ?? project.share.features,
  };
  if (!same(share, project.share)) next = { ...next, share };

  if (answer.members && !same(answer.members, project.members)) {
    const user = answer.members.find((member) => member.id === project.user.id) ?? project.user;
    next = { ...next, members: answer.members, user };
  }
  if (answer.space && (answer.space.name !== next.name || answer.space.baseCurrency !== next.baseCurrency)) {
    next = { ...next, name: answer.space.name, baseCurrency: answer.space.baseCurrency };
  }
  return next;
}

/** What was entered in a ledger just before it was deleted is in no list any more. */
function withoutLedgers<P extends Project>(project: P, ledgers: readonly unknown[]): P {
  const entities = { ...project.entities };
  for (const kind of IN_A_LEDGER) {
    entities[kind] = Object.fromEntries(
      Object.entries(entities[kind]).filter(([, row]) => !ledgers.includes(row.tripId)),
    );
  }
  return { ...project, entities };
}

/**
 * The server knows less than it did: it has been put back from a backup.
 *
 * Everything is fetched again from the beginning. What this person has added
 * waits to be sent meanwhile, and stops waiting if it turns out to be there
 * still. So does what is lost of somebody who has left, because no phone of
 * theirs will send it. Where the server has an older version of something than
 * this phone, now or once somebody else has sent it, `withNews` sends it the
 * one from here.
 */
function startedOver(project: Project & { share: Share }, backupRev: number): Project {
  const isMine = (row: ProjectRecord): boolean => row.createdBy === project.user.id;
  const isOrphaned = (row: ProjectRecord): boolean =>
    isLost(row) && !project.members.some(({ id }) => id === row.createdBy);
  const marked = (rows: Record<string, ProjectRecord>): Record<string, ProjectRecord> =>
    Object.fromEntries(
      Object.entries(rows).map(([id, row]) => [id, Number(row.rev) > backupRev ? { ...row, rev: LOST } : row]),
    );
  const entities = { ...project.entities };
  const pending = { ...project.pending };
  for (const kind of PROJECT_KINDS) {
    entities[kind] = marked(entities[kind]);
    const toSend = Object.entries(entities[kind]).filter(
      ([, row]) => isMine(row) || (kind !== 'busyBlocks' && isOrphaned(row)),
    );
    pending[kind] = { ...Object.fromEntries(toSend), ...marked(pending[kind]) };
  }
  const noteOrigins = marked(project.noteOrigins);
  return { ...project, entities, pending, noteOrigins, share: { ...project.share, rev: 0, heard: undefined, backupRev } };
}

/**
 * What the server called outdated without having anything newer to show for it
 * is sent the way everything else is, and then the later edit counts.
 */
function withoutOrigins(project: Project, outdated: ReadonlyMap<string, ProjectRecord | undefined>): Project {
  const noteOrigins = { ...project.noteOrigins };
  const notes = { ...project.pending.notes };
  for (const [id, origin] of outdated) {
    const note = notes[id];
    if (!note || noteOrigins[id] !== origin) continue;
    delete noteOrigins[id];
    // And it is not a new one, whatever it looks like from here.
    notes[id] = { ...note, rev: Math.max(0, Number(note.rev ?? 0)) };
  }
  return { ...project, noteOrigins, pending: { ...project.pending, notes } };
}

/**
 * What somebody who is back in a project has to send, as the member they are
 * now: what never got there, and whatever else they had added. As a rule the
 * server has all of that, and leaves it as it is. But whoever is only out
 * because it was put back from an older backup is the one who still has it.
 */
function toSendAgain(before: Project | undefined, user: Member): Pick<Project, 'entities' | 'pending'> {
  if (!before) return { entities: emptyRecords(), pending: emptyRecords() };
  const theirs = emptyRecords();
  for (const kind of PROJECT_KINDS) {
    const added = Object.entries(before.entities[kind]).filter(([, row]) => row.createdBy === before.user.id);
    theirs[kind] = { ...Object.fromEntries(added), ...before.pending[kind] };
  }
  const entities = keyed(
    recordsToResend(theirs, { from: { userId: before.user.id }, to: { userId: user.id, name: user.name } }),
  );
  const pending = { ...before.pending, busyBlocks: {} };
  for (const kind of PROJECT_KINDS) pending[kind] = { ...pending[kind], ...entities[kind] };
  return { entities, pending };
}

function shareFrom(session: Session, serverUrl: string): Share {
  return {
    serverUrl,
    token: session.token,
    spaceId: session.space.id,
    inviteCode: session.space.inviteCode,
    features: session.features ?? null,
    rev: 0,
  };
}

/** Give every record a new id, wherever the old one is mentioned. */
function withNewIds(project: Project, newId: () => string): Project {
  const ids = new Map<string, string>();
  for (const kind of PROJECT_KINDS) {
    for (const id of Object.keys(project.entities[kind])) ids.set(id, newId());
  }
  const replace = (_key: string, value: unknown): unknown =>
    typeof value === 'string' ? (ids.get(value) ?? value) : value;

  const renamed = (copies: DeviceCopy[]): DeviceCopy[] =>
    copies.map((copy) => ({ ...copy, id: ids.get(copy.id) ?? copy.id }));

  const entities = emptyRecords();
  for (const kind of PROJECT_KINDS) {
    const rows = JSON.parse(JSON.stringify(Object.values(project.entities[kind])), replace) as ProjectRecord[];
    entities[kind] = Object.fromEntries(rows.map((row) => [row.id, row]));
  }
  return {
    ...project,
    entities,
    phone: {
      ...project.phone,
      calendarCopies: renamed(project.phone.calendarCopies),
      reminderCopies: renamed(project.phone.reminderCopies),
    },
  };
}

/** Bring a saved project up to what this version expects, or refuse it. */
function restore(saved: Partial<Project> & { format?: number }): Project | null {
  if (!saved || typeof saved !== 'object' || !saved.id || !saved.user) return null;
  // Written by a newer version of the app. Better left alone than half read.
  if ((saved.format ?? 0) > FORMAT) return null;
  return {
    id: saved.id,
    name: saved.name ?? '',
    personal: saved.personal ?? false,
    baseCurrency: saved.baseCurrency ?? 'EUR',
    createdAt: saved.createdAt ?? 0,
    user: saved.user,
    members: saved.members ?? [saved.user],
    entities: { ...emptyRecords(), ...saved.entities },
    pending: { ...emptyRecords(), ...saved.pending },
    noteOrigins: saved.noteOrigins ?? {},
    share: saved.share ?? null,
    phone: {
      settings: { ...DEFAULT_CALENDAR_SETTINGS, ...saved.phone?.settings },
      calendarCopies: saved.phone?.calendarCopies ?? [],
      reminderCopies: saved.phone?.reminderCopies ?? [],
      missedSince: saved.phone?.missedSince ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// All of them together
// ---------------------------------------------------------------------------

export class Projects {
  private readonly documents: Documents;
  private readonly newId: (prefix?: string) => string;
  private readonly onChange: () => void;
  private readonly connect: (serverUrl: string, token: string | null) => ProjectClient;
  private readonly saveDelayMs: number;
  private readonly syncDelayMs: number;

  private readonly byId = new Map<string, Project>();
  private readonly links = new Map<string, Link>();
  private memory: AppMemory = { activeId: null, userName: '', closedHints: [], attempts: {}, placeNames: {} };

  /** Documents that have changed since they were last saved. */
  private readonly unsaved = new Set<string>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly syncTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The round of syncing under way, and the one waiting behind it. */
  private readonly rounds = new Map<string, Promise<void>>();
  private readonly nextRounds = new Map<string, Promise<void>>();
  private readonly sharing = new Map<string, Promise<void>>();
  private readonly joining = new Map<string, Promise<Project>>();
  private readonly unanswered = new Map<string, SentNotes>();
  private readonly ownLines = new OwnLines();
  /** The notes that are open on this phone, and how to take over what was just typed in them. */
  readonly openNotes = new Set<{ id: string; save: () => void }>();

  private readonly clients = new Map<string, ProjectClient>();
  private readonly phoneArchive: PhoneArchive;
  private readonly serverArchives = new Map<ProjectClient, ServerArchive>();

  /** The phone would not save. Usually it is full. */
  saveFailed = false;
  /** Saved projects that could not be read. Their files are left as they are. */
  unreadable = 0;

  constructor(options: ProjectsOptions) {
    this.documents = options.documents;
    this.newId = options.newId;
    this.onChange = options.onChange ?? (() => undefined);
    this.connect = options.connect ?? ((serverUrl, token) => new ProjectClient(serverUrl, token));
    this.saveDelayMs = options.saveDelayMs ?? SAVE_DELAY_MS;
    this.syncDelayMs = options.syncDelayMs ?? SYNC_DELAY_MS;
    this.phoneArchive = new PhoneArchive(this.documents, () => this.newId());
  }

  // -- opening the app -------------------------------------------------------

  /** Read what is on the phone. Afterwards there is always a personal project. */
  async open(legacy: LegacyState | null = null): Promise<void> {
    await Promise.all(
      this.documents.names(PROJECT_PREFIX).map(async (name) => {
        const loaded = await this.documents.load<Partial<Project>>(name);
        const project = loaded.status === 'ok' ? restore(loaded.value) : null;
        if (project) this.byId.set(project.id, project);
        else this.unreadable++;
      }),
    );

    const memory = await this.documents.load<Partial<AppMemory>>(APP_DOCUMENT);
    if (memory.status === 'ok') this.memory = { ...this.memory, ...memory.value };

    if (!this.all.some((project) => project.personal)) {
      this.put(this.blank({ name: 'Personal', personal: true }));
    }
    if (legacy) this.adopt(legacy);
    this.flush();
    this.onChange();
  }

  /** Turn the one shared project of the first version into one of several. */
  private adopt(legacy: LegacyState): void {
    const { token, user, space, serverUrl } = legacy;
    if (!token || !user || !space || !serverUrl) return;
    // Already done, but the app was closed before the old copy was cleared away.
    if (this.all.some((project) => project.share?.spaceId === space.id)) return;

    const live = emptyRecords();
    const pending = emptyRecords();
    for (const kind of PROJECT_KINDS) {
      for (const row of Object.values(legacy.entities?.[kind] ?? {})) {
        if (!row.deleted) live[kind][row.id] = row;
      }
      for (const row of Object.values(legacy.pending?.[kind] ?? {})) {
        pending[kind][row.id] = row.deleted ? { id: row.id, updatedAt: row.updatedAt, deleted: true } : row;
      }
    }

    const project: Project = {
      ...this.blank({ name: space.name }),
      baseCurrency: space.baseCurrency,
      user,
      members: legacy.members ?? [user],
      entities: live,
      pending,
      // From the beginning: it costs one bigger pull, and puts right anything
      // the old version may have missed.
      share: { serverUrl, token, spaceId: space.id, inviteCode: space.inviteCode, features: null, rev: 0 },
      phone: {
        settings: withoutSwitch({ ...DEFAULT_CALENDAR_SETTINGS, ...legacy.settings }),
        calendarCopies: [],
        reminderCopies: Object.entries(legacy.reminders ?? {}).map(([id, nativeId]) => ({
          id,
          nativeId,
          place: legacy.settings?.reminderListId ?? '',
          version: 0,
        })),
      },
    };
    this.put(project);
    this.remember({ activeId: project.id });
    this.rememberName(user.name);
  }

  // -- looking ---------------------------------------------------------------

  /** Personal first, then in the order they were added. */
  get all(): Project[] {
    return [...this.byId.values()].sort(
      (a, b) => Number(b.personal) - Number(a.personal) || a.createdAt - b.createdAt,
    );
  }

  get personal(): Project {
    return this.all[0]!;
  }

  get active(): Project {
    return this.byId.get(this.memory.activeId ?? '') ?? this.personal;
  }

  get(id: string): Project | undefined {
    return this.byId.get(id);
  }

  link(id: string): Link {
    return this.links.get(id) ?? NEW_LINK;
  }

  get userName(): string {
    return this.memory.userName;
  }

  get closedHints(): readonly string[] {
    return this.memory.closedHints;
  }

  /** The connection a shared project uses, or null for one that is not. */
  client(id: string): ProjectClient | null {
    const share = this.byId.get(id)?.share;
    if (!share) return null;
    const known = this.clients.get(share.token);
    if (known) return known;
    const client = this.connect(share.serverUrl, share.token);
    this.clients.set(share.token, client);
    return client;
  }

  /**
   * Where a project's chats are kept.
   *
   * On this phone, except for a household whose own server keeps an archive for
   * everybody. A server too old to say what it can do is one of those.
   */
  archive(id: string): ChatArchive {
    const client = this.client(id);
    const features = this.byId.get(id)?.share?.features;
    if (!client || (features && !features.includes('archive'))) return this.phoneArchive;
    const archive = this.serverArchives.get(client) ?? new ServerArchive(client);
    this.serverArchives.set(client, archive);
    return archive;
  }

  // -- changing things -------------------------------------------------------

  /** Create, change and delete records of one kind. */
  edit(
    id: string,
    kind: EntityKind,
    rows: readonly (Partial<ProjectRecord> & { id: string })[],
    gone: readonly string[] = [],
  ): void {
    const project = this.byId.get(id);
    if (!project || (rows.length === 0 && gone.length === 0)) return;
    if (project.share && kind === 'notes') {
      for (const { id: note, body } of rows) {
        const before = project.entities.notes[note]?.body;
        if (typeof body === 'string') this.ownLines.add(note, String(before ?? ''), body);
      }
    }
    this.put(withEdits(project, kind, rows, gone));
    if (project.share) this.syncSoon(id);
  }

  /** Whether a line of a note was written on this phone. */
  hasWritten(note: string, line: string): boolean {
    return this.ownLines.includes(note, line);
  }

  /** Change what this phone does with a project's plans and to-dos. */
  setOnThisPhone(id: string, change: Partial<OnThisPhone>): void {
    const project = this.byId.get(id);
    if (project) this.put({ ...project, phone: { ...project.phone, ...change } });
  }

  /**
   * Note which entries were just written into the phone's calendar or
   * reminders, and which were taken out.
   *
   * Each goes with its record, in whichever project that is by now: writing
   * takes a moment, and in that moment a plan can be moved or deleted. Returns
   * the entries whose record is gone, so that they can be taken out again.
   */
  noteCopies(
    list: 'calendarCopies' | 'reminderCopies',
    written: readonly DeviceCopy[],
    removed: readonly DeviceCopy[],
  ): DeviceCopy[] {
    const kind: EntityKind = list === 'calendarCopies' ? 'events' : 'tasks';
    const homeless = new Set(written);

    for (const { id, entities, phone } of this.all) {
      const here = written.filter((copy) => entities[kind][copy.id]);
      for (const copy of here) homeless.delete(copy);

      const superseded = new Set(here.map((copy) => copy.id));
      const gone = new Set(removed.map((copy) => copy.nativeId));
      const kept = phone[list].filter((copy) => !superseded.has(copy.id) && !gone.has(copy.nativeId));
      if (here.length === 0 && kept.length === phone[list].length) continue;
      this.setOnThisPhone(id, { [list]: [...kept, ...here] });
    }
    return [...homeless];
  }

  /** What the calendars and lists in use are called. Another phone knows them by nothing else. */
  get placeNames(): Readonly<Record<string, string>> {
    return this.memory.placeNames;
  }

  namePlace(id: string, name: string): void {
    if (this.memory.placeNames[id] !== name) this.remember({ placeNames: { ...this.memory.placeNames, [id]: name } });
  }

  /**
   * A calendar or list goes by another id here than the one on record, and so
   * do entries in it: `ids` has their new ones by the old.
   */
  renumber(
    list: 'calendarCopies' | 'reminderCopies',
    from: string,
    to: string,
    ids: ReadonlyMap<string, string>,
  ): void {
    const given = new Set(ids.values());
    const now = <P extends string | null>(place: P): P | string => (place === from ? to : place);
    for (const { id, phone } of this.all) {
      const { settings } = phone;
      const copies = phone[list].flatMap((copy) => {
        if (copy.place !== from) return [copy];
        const nativeId = ids.get(copy.nativeId) ?? copy.nativeId;
        // Whatever else was on record under one of these is not what it is now.
        return ids.has(copy.nativeId) || !given.has(nativeId) ? [{ ...copy, place: to, nativeId }] : [];
      });
      this.setOnThisPhone(id, {
        settings: {
          ...settings,
          calendarId: now(settings.calendarId),
          reminderListId: now(settings.reminderListId),
          availabilityCalendarIds: [...new Set(settings.availabilityCalendarIds.map(now))],
        },
        [list]: copies,
      });
    }
  }

  activate(id: string): void {
    if (!this.byId.has(id) || this.active.id === id) return;
    this.remember({ activeId: id });
    this.onChange();
    void this.sync(id);
  }

  closeHint(hint: string): void {
    if (this.memory.closedHints.includes(hint)) return;
    this.remember({ closedHints: [...this.memory.closedHints, hint] });
    this.onChange();
  }

  /**
   * Start another project, on this phone, and switch to it.
   *
   * `bring` moves things over from Personal: they belong to the new project
   * from then on, entries in the phone's calendar included.
   */
  start(name: string, options: { userName?: string; bring?: readonly MoveGroup[] } = {}): Project {
    if (options.userName?.trim()) this.rememberName(options.userName);
    const personal = this.personal;
    const blank = this.blank({ name });
    const moving = recordsToMove(personal.entities, options.bring ?? [], {
      from: { userId: personal.user.id },
      to: { userId: blank.user.id, name: blank.user.name },
    });

    const moved = new Set(Object.values(moving).flatMap((rows) => rows.map((row) => row.id)));
    const { calendarCopies, reminderCopies } = personal.phone;
    const project: Project = {
      ...blank,
      entities: keyed(moving),
      phone: {
        ...blank.phone,
        calendarCopies: calendarCopies.filter((copy) => moved.has(copy.id)),
        reminderCopies: reminderCopies.filter((copy) => moved.has(copy.id)),
      },
    };

    // Safely in its new place before it leaves the old one. If the phone is
    // full this throws, and nothing has moved.
    this.documents.save(documentOf(project.id), { format: FORMAT, ...project });
    this.byId.set(project.id, project);

    if (moved.size > 0) {
      const entities = { ...personal.entities };
      for (const kind of Object.keys(moving) as EntityKind[]) {
        entities[kind] = Object.fromEntries(
          Object.entries(entities[kind]).filter(([recordId]) => !moved.has(recordId)),
        );
      }
      this.put({
        ...personal,
        entities,
        phone: {
          ...personal.phone,
          calendarCopies: calendarCopies.filter((copy) => !moved.has(copy.id)),
          reminderCopies: reminderCopies.filter((copy) => !moved.has(copy.id)),
        },
      });
    }

    this.remember({ activeId: project.id });
    this.flush();
    this.onChange();
    return project;
  }

  // -- sharing ---------------------------------------------------------------

  /**
   * Make a project shareable, so that it has an invite.
   *
   * Everything in it goes to the server. Does nothing if that has already
   * happened, and once only however often the button is pressed.
   */
  share(id: string, options: { serverUrl: string; userName: string; signupSecret?: string }): Promise<void> {
    const underWay = this.sharing.get(id);
    if (underWay) return underWay;
    const work = this.shareNow(id, options).finally(() => this.sharing.delete(id));
    this.sharing.set(id, work);
    return work;
  }

  private async shareNow(
    id: string,
    { serverUrl, userName, signupSecret }: { serverUrl: string; userName: string; signupSecret?: string },
  ): Promise<void> {
    const before = this.byId.get(id);
    if (!before || before.share) return;
    if (before.personal) throw new Error('The personal project is never shared.');

    const url = normaliseServerUrl(serverUrl) ?? '';
    this.rememberName(userName);
    const session = await this.once(`share ${id} ${url}`, (attempt) =>
      this.connect(url, null).createSpace({
        spaceName: before.name,
        userName: userName.trim(),
        baseCurrency: before.baseCurrency,
        signupSecret,
        attempt,
      }),
    );

    // Read again: there may have been edits while the server was answering.
    const project = this.byId.get(id);
    if (!project) {
      // Or it was deleted, and then nothing of it should be left there either.
      await this.connect(url, session.token).leave(true).catch(() => undefined);
      return;
    }
    const entities = keyed(
      recordsToShare(project.entities, {
        from: { userId: project.user.id },
        to: { userId: session.user.id, name: session.user.name },
      }),
    );
    this.put({
      ...project,
      user: session.user,
      members: [session.user],
      entities,
      pending: entities,
      share: shareFrom(session, url),
    });
    this.flush();
    // The name may have been corrected since it was first sent there. Otherwise
    // the old one would come back with the first answer.
    if (project.name !== session.space.name) await this.rename(id, project.name).catch(() => undefined);
    void this.sync(id);
  }

  /**
   * Join somebody else's project and switch to it. Once only, however often the
   * button is pressed: the second time would replace the key from the first.
   */
  join(options: {
    inviteCode: string;
    serverUrl: string;
    userName: string;
    signupSecret?: string;
  }): Promise<Project> {
    const url = normaliseServerUrl(options.serverUrl) ?? '';
    const code = normaliseInviteCode(options.inviteCode) ?? options.inviteCode;
    const invite = `${code} ${url}`;
    const underWay = this.joining.get(invite);
    if (underWay) return underWay;
    const work = this.joinNow(code, url, options).finally(() => this.joining.delete(invite));
    this.joining.set(invite, work);
    return work;
  }

  private async joinNow(
    code: string,
    url: string,
    options: { userName: string; signupSecret?: string },
  ): Promise<Project> {
    const known = this.all.find(({ share }) => share?.inviteCode === code && share.serverUrl === url);
    if (known && (await this.isIn(known.id))) {
      this.activate(known.id);
      return known;
    }

    this.rememberName(options.userName);
    const session = await this.once(`join ${code} ${url}`, (attempt) =>
      this.connect(url, null).joinSpace({
        inviteCode: code,
        userName: options.userName.trim(),
        signupSecret: options.signupSecret,
        attempt,
      }),
    );

    // By its id alone, because the same service can have more than one address.
    const twin = this.all.find(({ share }) => share?.spaceId === session.space.id);
    if (twin && (await this.isIn(twin.id))) {
      // In it already, behind a code that has since changed. Being in it twice
      // would only confuse the others.
      await this.connect(url, session.token).leave(false).catch(() => undefined);
      this.activate(twin.id);
      return twin;
    }

    const project: Project = {
      ...(twin ?? this.blank({ name: session.space.name })),
      name: session.space.name,
      baseCurrency: session.space.baseCurrency,
      user: session.user,
      members: [session.user],
      // Back in after having been taken out: what the server has now counts,
      // apart from what it has never seen.
      ...toSendAgain(twin, session.user),
      share: shareFrom(session, url),
    };
    this.links.delete(project.id);
    this.put(project);
    this.remember({ activeId: project.id });
    this.flush();
    this.onChange();
    await this.sync(project.id);
    return this.byId.get(project.id) ?? project;
  }

  /**
   * Whether this phone is still in a project, as far as can be found out now.
   * Somebody may have been taken out a while ago without having heard of it.
   */
  private async isIn(id: string): Promise<boolean> {
    await this.knock(id);
    await this.sync(id);
    return this.byId.has(id) && !this.link(id).shutOut;
  }

  /**
   * Ask again whether this phone is let in, after it was turned away. Somebody
   * who was taken out stays out. But a server at home that was started without
   * its data turns away everybody, and only until its owner has put it back.
   */
  async knock(id: string): Promise<void> {
    if (!this.link(id).shutOut) return;
    const letIn = await this.client(id)?.me().then(() => true, () => false);
    if (letIn && this.byId.get(id)?.share) this.setLink(id, { shutOut: false });
  }

  /**
   * Ask a server for something that must not happen twice.
   *
   * The answer can get lost on its way back. Whoever then tries again, even
   * after closing the app, says that it is still the same attempt. Or they would
   * be in the project a second time, as somebody who is never going to take out
   * the bins.
   */
  private async once<T>(what: string, ask: (attempt: string) => Promise<T>): Promise<T> {
    const attempt = this.memory.attempts[what] ?? `${this.newId('try')}-${this.newId()}`;
    this.remember({ attempts: { ...this.memory.attempts, [what]: attempt } });
    this.flush();

    const settled = (): void => {
      const { [what]: _done, ...others } = this.memory.attempts;
      this.remember({ attempts: others });
    };
    try {
      const answer = await ask(attempt);
      settled();
      return answer;
    } catch (error) {
      if (!(error instanceof ApiError && error.isTransient)) settled();
      throw error;
    }
  }

  /**
   * Leave a shared project. `removeMine` also takes back everything this person
   * added. When the last person leaves, the project is deleted for good.
   * Returns it as `forget` does.
   */
  async leave(id: string, removeMine: boolean): Promise<Project | undefined> {
    const project = this.byId.get(id);
    const client = this.client(id);
    if (!project || !client) return;

    // What is meant to stay for the others has to get there first.
    if (!removeMine && pendingCount(project) > 0) {
      await this.sync(id);
      const now = this.byId.get(id);
      if (now && pendingCount(now) > 0 && !this.link(id).shutOut) {
        throw new ApiError('Your last changes have not reached the others yet.', 0);
      }
    }
    try {
      await client.leave(removeMine);
    } catch (error) {
      if (!(error instanceof ApiError && error.isRefused)) throw error;
      // Not in it any more as it is.
    }
    return this.forget(id);
  }

  /**
   * Take a project off this phone. For one that is not shared, delete it.
   * Returns it as it was at the very end.
   */
  forget(id: string): Project | undefined {
    const project = this.byId.get(id);
    if (!project || project.personal) return;
    clearTimeout(this.syncTimers.get(id));
    this.syncTimers.delete(id);
    if (project.share) this.clients.delete(project.share.token);
    this.byId.delete(id);
    this.links.delete(id);
    this.unanswered.delete(id);
    this.unsaved.delete(id);
    this.documents.remove(documentOf(id));
    this.onChange();
    return project;
  }

  /** Go on alone with a project the server no longer lets this phone into. */
  keepAsOwn(id: string): void {
    const project = this.byId.get(id);
    if (!project?.share) return;
    this.links.delete(id);
    // New ids, because the old ones still belong to the shared project. That
    // would get in the way if this copy were ever shared itself.
    const copy = withNewIds(project, () => this.newId());
    this.put({
      ...copy,
      members: [project.user],
      // When the others are busy was only for the people in there with them.
      entities: { ...copy.entities, busyBlocks: {} },
      pending: emptyRecords(),
      noteOrigins: {},
      share: null,
      phone: { ...copy.phone, settings: withoutBusyTimes(copy.phone.settings) },
    });
    this.flush();
  }

  async rename(id: string, name: string): Promise<void> {
    const text = name.trim().slice(0, NAME_MAX);
    if (!text) return;
    await this.client(id)?.renameSpace(text);
    const project = this.byId.get(id);
    if (project) this.put({ ...project, name: text });
  }

  /** Change what this person is called, here and wherever a name is asked for. */
  async renameSelf(id: string, name: string): Promise<void> {
    const text = name.trim().slice(0, NAME_MAX);
    if (!text) return;
    await this.client(id)?.renameSelf(text);
    const project = this.byId.get(id);
    if (project) this.put(withUserName(project, text));
    this.rememberName(text);
    this.onChange();
  }

  /** Take someone out who is not there any more, or never should have been. */
  async removeMember(id: string, memberId: string): Promise<void> {
    await this.client(id)?.removeMember(memberId);
    await this.sync(id);
  }

  /** Replace the invite code. The old one stops working. */
  async rotateInvite(id: string): Promise<void> {
    const answer = await this.client(id)?.rotateInvite();
    const project = this.byId.get(id);
    if (answer && project?.share) {
      this.put({ ...project, share: { ...project.share, inviteCode: answer.inviteCode } });
      this.flush();
    }
  }

  /** They have read what the others will not get to see. */
  noted(id: string): void {
    const project = this.byId.get(id);
    if (project?.share?.refused) this.put({ ...project, share: { ...project.share, refused: null } });
  }

  // -- keeping in step -------------------------------------------------------

  /** What the open connection notices between two rounds of syncing. */
  setLink(id: string, change: Partial<Link>): void {
    const link = this.link(id);
    const next = { ...link, ...change };
    if (!this.byId.has(id) || same(link, next)) return;
    this.links.set(id, next);
    this.onChange();
  }

  async syncAll(): Promise<void> {
    await Promise.all(this.all.filter(isShared).map(({ id }) => this.knock(id).then(() => this.sync(id))));
  }

  /** The server says it is at `rev`. Fetch what is missing, if anything is. */
  async catchUp(id: string, rev: number): Promise<void> {
    // The round under way may well be fetching it already.
    await this.rounds.get(id);
    const known = this.byId.get(id)?.share?.rev;
    if (known === undefined || rev <= known) return;
    // And one that began just now is sure to.
    await (this.rounds.get(id) ?? this.sync(id));
  }

  private syncSoon(id: string): void {
    clearTimeout(this.syncTimers.get(id));
    this.syncTimers.set(
      id,
      setTimeout(() => {
        this.syncTimers.delete(id);
        void this.sync(id);
      }, this.syncDelayMs),
    );
  }

  /**
   * Make sure a round of syncing starts after this moment, and resolve when it
   * is done. Never rejects; `link` says how it went.
   *
   * Rounds of one project never overlap, or one could undo what the other just
   * applied. Whoever asks while one is under way shares the next.
   */
  sync(id: string): Promise<void> {
    if (!this.byId.get(id)?.share || this.link(id).shutOut) return Promise.resolve();
    const waiting = this.nextRounds.get(id);
    if (waiting) return waiting;

    const begin = (): Promise<void> => {
      // Not until it is on record. What a round does is noticed by the screens,
      // and they may well ask for another there and then.
      const round = Promise.resolve()
        .then(() => this.round(id))
        .finally(() => this.rounds.delete(id));
      this.rounds.set(id, round);
      return round;
    };
    const underWay = this.rounds.get(id);
    if (!underWay) return begin();

    const next = underWay.then(() => {
      this.nextRounds.delete(id);
      return begin();
    });
    this.nextRounds.set(id, next);
    return next;
  }

  /**
   * Send, then fetch. In that order, so that an edit made offline is on the
   * server before it is asked what is new; the other way round, the older copy
   * it has would come back and replace the edit.
   */
  private async round(id: string): Promise<void> {
    const client = this.client(id);
    if (!client) return;

    try {
      // Sent, and then never asked what is there. Should the server have been
      // put back from a backup since, the next answer would not show it.
      const { rev = 0, heard = 0 } = this.byId.get(id)?.share ?? {};
      if (heard > rev) await this.fetchAll(id, client);
      for (let tries = 1; ; tries++) {
        let full: ApiError | null = null;
        const outdated = await this.sendAll(id, client).catch((error: unknown) => {
          if (!(error instanceof ApiError) || error.status !== 429) throw error;
          full = error;
          return new Map<string, undefined>();
        });
        // Even if the server takes no more for now, it may have something new.
        await this.fetchAll(id, client);
        if (full) throw full;
        const project = this.byId.get(id);
        if (!project) return;

        // Fetching can leave something new to send: a note that now has in it
        // what somebody else has written as well, for one.
        if (pendingCount(project) === 0) break;
        if (outdated.size > 0) this.put(withoutOrigins(project, outdated));
        if (tries === MOST_TRIES) {
          this.syncSoon(id);
          break;
        }
      }

      this.unanswered.delete(id);
      this.setLink(id, { online: true, outage: false, lastSyncAt: Date.now(), problem: null });
    } catch (error) {
      if (!(error instanceof ApiError)) this.setLink(id, { problem: String(error) });
      else if (error.isRefused) this.setLink(id, { shutOut: true, presence: [] });
      else if (error.isTransient) this.setLink(id, { online: false, outage: error.status !== 0 });
      else this.setLink(id, { online: true, outage: false, problem: error.message });
    }
  }

  /** Returns the notes that somebody else has changed as well, as they were before that. */
  private async sendAll(id: string, client: ProjectClient): Promise<Map<string, ProjectRecord | undefined>> {
    const outdated = new Map<string, ProjectRecord | undefined>();
    const unanswered = this.unanswered.get(id) ?? new SentNotes();
    this.unanswered.set(id, unanswered);

    for (;;) {
      const current = this.byId.get(id);
      // After a backup was put back, what it still had has to be known first.
      const isKnown = current?.share && current.share.rev >= (current.share.backupRev ?? 0);
      const batch = current && isKnown ? nextBatch(current, outdated) : null;
      if (!current || !batch) return outdated;

      const before = withFirstVersions(current, batch);
      if (before !== current) this.put(before);
      for (const note of batch.changes.notes ?? []) unanswered.add(note);
      const answer = await client.push(batch.changes);
      const project = this.byId.get(id);
      if (!project) return outdated;
      for (const note of answer.conflicts?.notes ?? []) outdated.set(note, before.noteOrigins[note]);
      this.put(withRevision(withRefusal(withoutBatch(project, batch, answer), batch, answer.errors), answer));
    }
  }

  private async fetchAll(id: string, client: ProjectClient): Promise<void> {
    for (;;) {
      const share = this.byId.get(id)?.share;
      if (!share) return;
      const since = share.rev;
      const answer = await client.pull(since, PROJECT_KINDS, share.heard);
      // A server from before this was part of every answer has to be asked.
      const news = answer.space ? answer : { ...answer, ...(await client.me()), rev: answer.rev };

      // Whoever has deleted a note cannot have seen what is being typed in it here.
      const deleted = (news.changes.notes ?? []).filter((note) => note.deleted).map((note) => note.id);
      for (const note of this.openNotes) if (deleted.includes(note.id)) note.save();
      const project = this.byId.get(id);
      if (!project || !isShared(project)) return;
      // Servers from before `backupRev` give it away by having less than before.
      const seen = Math.max(since, share.heard ?? 0);
      if (answer.backupRev !== undefined || (!answer.more && answer.rev < seen)) {
        this.put(startedOver(project, answer.backupRev ?? answer.rev));
        continue;
      }
      const next = withNews(project, news, this.unanswered.get(id) ?? new SentNotes(), this.ownLines);
      if (next !== project) this.put(next);
      if (!answer.more || answer.rev <= since) return;
    }
  }

  // -- saving ----------------------------------------------------------------

  /** Save everything that has changed. Call when the app may be closed. */
  flush(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;

    // The app's own memory last, so that it never counts on a project that was
    // not saved after all.
    const inOrder = [...this.unsaved].sort((a, b) => Number(a === APP_DOCUMENT) - Number(b === APP_DOCUMENT));
    for (const id of inOrder) {
      try {
        if (id === APP_DOCUMENT) this.documents.save(APP_DOCUMENT, this.memory);
        else this.documents.save(documentOf(id), { format: FORMAT, ...this.byId.get(id)! });
        this.unsaved.delete(id);
      } catch {
        // Still in memory, and tried again shortly.
      }
    }

    const failed = this.unsaved.size > 0;
    if (failed) this.saveTimer = setTimeout(() => this.flush(), SAVE_RETRY_MS);
    if (failed !== this.saveFailed) {
      this.saveFailed = failed;
      this.onChange();
    }
  }

  private saveSoon(document: string): void {
    this.unsaved.add(document);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), this.saveDelayMs);
  }

  private put(project: Project): void {
    this.byId.set(project.id, project);
    this.saveSoon(project.id);
    this.onChange();
  }

  private remember(change: Partial<AppMemory>): void {
    this.memory = { ...this.memory, ...change };
    this.saveSoon(APP_DOCUMENT);
  }

  private rememberName(name: string): void {
    const text = name.trim().slice(0, NAME_MAX);
    if (!text) return;
    if (text !== this.memory.userName) this.remember({ userName: text });
    if (this.personal.user.name !== text) this.put(withUserName(this.personal, text));
  }

  private blank(given: { name: string; personal?: boolean }): Project {
    const id = this.newId();
    const createdAt = Date.now();
    const user: Member = {
      id: this.newId('me'),
      spaceId: id,
      name: this.memory.userName,
      color: '',
      createdAt,
    };
    // Someone who has their plans copied into their calendar wants that for the
    // next project too. What is in their calendar stays their own business.
    const settings = given.personal ? DEFAULT_CALENDAR_SETTINGS : withoutBusyTimes(this.personal.phone.settings);
    return {
      id,
      name: given.name.trim().slice(0, NAME_MAX),
      personal: given.personal ?? false,
      baseCurrency: this.all[0]?.baseCurrency ?? 'EUR',
      createdAt,
      user,
      members: [user],
      entities: emptyRecords(),
      pending: emptyRecords(),
      noteOrigins: {},
      share: null,
      phone: { settings, calendarCopies: [], reminderCopies: [] },
    };
  }
}

const documentOf = (id: string): string => `${PROJECT_PREFIX}${id}`;

/** Who gets to see when somebody is busy is decided anew for every group of people. */
function withoutBusyTimes(settings: CalendarSettings): CalendarSettings {
  return { ...settings, availabilityCalendarIds: [], shareBusyTitles: false };
}

/** There used to be a calendar and a switch. Now there is a calendar or there is none. */
function withoutSwitch({
  autoMirror = true,
  ...settings
}: CalendarSettings & { autoMirror?: boolean }): CalendarSettings {
  return autoMirror ? settings : { ...settings, calendarId: null };
}

function withUserName(project: Project, name: string): Project {
  const user = { ...project.user, name };
  return {
    ...project,
    user,
    members: project.members.map((member) => (member.id === user.id ? user : member)),
  };
}

/** Changes the server would not take are not sent again, so somebody has to hear of it. */
function withRefusal(project: Project, { changes }: Batch, errors: PushAnswer['errors']): Project {
  const [first, ...others] = errors;
  if (!first || !project.share) return project;

  const row = changes[first.kind]?.find(({ id }) => id === first.id);
  const name = String(row?.title || row?.name || row?.description || row?.url || '').slice(0, 60);
  const what = name
    ? `“${name}”${others.length > 0 ? ` and ${others.length} more` : ''}`
    : `${others.length > 0 ? errors.length : 'one'} of your changes`;
  const text = `The others will not see ${what}. The reason given was: ${first.message}.`;

  const unread = project.share.refused;
  if (unread?.includes(text)) return project;
  return { ...project, share: { ...project.share, refused: unread ? `${unread}\n\n${text}` : text } };
}
