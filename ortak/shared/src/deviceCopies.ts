/**
 * Keeping the phone's calendar and reminders in line with Mandalina.
 *
 * `calendarWork.ts` says what is missing; this does it, one thing at a time,
 * and keeps the books. It is written against a small interface instead of the
 * phone itself, because what can go wrong here, a second copy of every plan in
 * somebody's real calendar, has to be tested without one.
 *
 * Nothing in here ever asks for permission. It works away unseen, and a
 * question that appears for no visible reason gets a "no".
 */

import { planBusyUpdate, type CalendarBlock } from './availability.js';
import {
  pendingCalendarWork,
  pendingReminderWork,
  planHere,
  resembles,
  says,
  shownHere,
  shownOfPlan,
  type CalendarSettings,
  type CopyWork,
  type DeviceCopy,
  type Shown,
} from './calendarWork.js';
import { isShared, type Project, type Projects } from './projects.js';
import type { BusyBlock, EventItem, TaskItem } from './types.js';

/** A calendar, or a list of reminders. */
export interface Place {
  id: string;
  /** What its owner knows it by. That is the same on their next phone, the id need not be. */
  name: string;
  /** Whether entries can be put into it. */
  writable: boolean;
  /** Switched off in the calendar app. Android then does not say what is in it. */
  hidden: boolean;
}

/**
 * What the phone itself calls a calendar.
 *
 * Android only numbers them, on every phone anew. So that the same number is
 * not taken for the same calendar, the id has whose it is after the number.
 */
export const nativePlace = (id: string): string => id.split('|')[0]!;

/** Something in the phone's calendar or reminders that Mandalina put there. */
export interface FoundEntry {
  nativeId: string;
  title: string;
  /** When it begins or is due. */
  at: number | null;
  /** A reminder that has been ticked off. */
  done?: boolean;
}

/** A calendar app or a reminders app, as far as Mandalina needs one. */
export interface CopyTarget<T> {
  /** Entries are only numbered, as on Android, and have other numbers on another phone. */
  numbered?: boolean;
  /** Whether Mandalina may use it. Must not ask. */
  allowed(): Promise<boolean>;
  /** Every calendar or list there is on this phone. */
  places(): Promise<Place[]>;
  /** What Mandalina has put in `place`, at least around the time of these. */
  ours(place: string, around: readonly Shown[]): Promise<FoundEntry[]>;
  create(place: string, record: T, settings: CalendarSettings): Promise<string>;
  /**
   * Returns false if the entry is not there any more. `was` is what it said the
   * last time, for telling whether a number is still that of the same entry.
   */
  update(nativeId: string, record: T, settings: CalendarSettings, was?: Shown): Promise<boolean>;
  remove(nativeId: string, place: string, was?: Shown): Promise<void>;
}

/** Something in the phone's calendar that takes up time. */
export interface BusyEntry extends CalendarBlock {
  /** Whether Mandalina has put it there, be it on this phone or on another. */
  ours?: boolean;
}

export interface PhoneCalendar extends CopyTarget<EventItem> {
  /** Whether the person has said no, as opposed to never having been asked. */
  refused(): Promise<boolean>;
  /** What is in these calendars between two moments, titles included. */
  busy(calendarIds: readonly string[], from: number, to: number): Promise<BusyEntry[]>;
}

/** Why something does not work the way the person has chosen. */
export type CopyTrouble = 'permission' | 'gone' | 'hidden' | 'failed';
/** Plans copied into the calendar, to-dos into Reminders, and telling the others when one is busy. */
export type CopyWhat = 'calendar' | 'reminders' | 'busy';

/** What is different between plans and to-dos. */
interface Kind<T> {
  name: 'calendar' | 'reminders';
  list: 'calendarCopies' | 'reminderCopies';
  records(project: Project): T[];
  place(settings: CalendarSettings): string | null;
  /** Every calendar or list that the person has chosen for something. */
  chosen(settings: CalendarSettings): (string | null)[];
  work(
    records: readonly T[],
    copies: readonly DeviceCopy[],
    place: string,
    settings: CalendarSettings,
  ): CopyWork<T>;
  /** What its entry says. */
  shown(record: T): Shown;
  /** Still to come, or still to do. */
  ahead(record: T): boolean;
}

const PLANS: Kind<EventItem> = {
  name: 'calendar',
  list: 'calendarCopies',
  records: (project) => (Object.values(project.entities.events) as unknown as EventItem[]).map(planHere),
  place: (settings) => settings.calendarId,
  chosen: (settings) => [settings.calendarId, ...settings.availabilityCalendarIds],
  work: pendingCalendarWork,
  shown: shownOfPlan,
  ahead: (event) => event.endsAt >= Date.now(),
};

const TODOS: Kind<TaskItem> = {
  name: 'reminders',
  list: 'reminderCopies',
  records: (project) => Object.values(project.entities.tasks) as unknown as TaskItem[],
  place: (settings) => settings.reminderListId,
  chosen: (settings) => [settings.reminderListId],
  work: pendingReminderWork,
  shown: ({ title, dueAt }) => ({ title, at: dueAt }),
  ahead: (task) => !task.done,
};

/** How many entries to write before putting them on record. */
const NOTE_EVERY = 25;

/** Find an entry that says one of these, and take it off the list. */
function take(entries: FoundEntry[], ...shown: Shown[]): FoundEntry | null {
  const found = entries.find((entry) => !entry.done && shown.some((one) => says(entry, one)));
  if (!found) return null;
  // Several times, if somebody has made it weekly.
  const others = entries.filter((entry) => entry.nativeId !== found.nativeId);
  entries.splice(0, entries.length, ...others);
  return found;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How often to compare notes with a calendar that others may write to as well. */
const COMPARE_EVERY = 5 * MINUTE;
/** How long one phone waits for the other to make way before it does so itself. */
const TURN = 10 * MINUTE;
/** How far ahead busy times are published. Two months covers any real planning. */
const BUSY_AHEAD = 60 * DAY;
/** How old published busy times may get while the app is open. */
const BUSY_EVERY = 30 * MINUTE;
/** How long they are still worth something when a calendar they came from is not there any more. */
const BUSY_KEPT = 2 * DAY;

export class DeviceCopies {
  private tail: Promise<void> = Promise.resolve();
  private next: Promise<void> | null = null;
  private returning = false;

  /** Versions of records that could not be written, so as not to keep trying. */
  private readonly failed = new Set<string>();
  private readonly troubles = new Map<string, CopyTrouble>();
  /** When a project's entries were last compared with what is in the calendar. */
  private readonly compared = new Map<string, number>();
  /** Which calendars or lists were looked for since somebody came back. */
  private readonly lookedFor = new Map<string, string>();
  /** When a project's busy times were last published, with what choices, and after how many changes. */
  private readonly published = new Map<string, { choices: string; changes: number; at: number }>();
  /** How often Mandalina has changed something in the phone's calendar. */
  private changes = 0;

  constructor(
    private readonly projects: Projects,
    private readonly phone: { calendar: PhoneCalendar; reminders?: CopyTarget<TaskItem> | null },
    private readonly onTrouble: () => void = () => undefined,
  ) {}

  trouble(projectId: string, what: CopyWhat): CopyTrouble | null {
    return this.troubles.get(`${what}:${projectId}`) ?? null;
  }

  /**
   * Bring everything in line, one pass at a time. Never rejects.
   *
   * `returning` is for somebody coming back to the app: they may have changed
   * something in the phone's settings or calendar in the meantime.
   */
  run(options: { returning?: boolean } = {}): Promise<void> {
    if (options.returning) {
      this.returning = true;
      this.failed.clear();
    }
    this.next ??= this.afterwards(() => {
      this.next = null;
      return this.pass();
    });
    return this.next;
  }

  /**
   * A project has left this phone. Take out what still lay ahead; what is over
   * stays in the calendar, as it would in a diary.
   */
  takeOut(project: Project): Promise<void> {
    return this.afterwards(async () => {
      await this.empty(PLANS, this.phone.calendar, project);
      if (this.phone.reminders) await this.empty(TODOS, this.phone.reminders, project);
    });
  }

  private afterwards(work: () => Promise<void>): Promise<void> {
    this.tail = this.tail.then(work).catch(() => undefined);
    return this.tail;
  }

  private async pass(): Promise<void> {
    // Somebody who comes back may just have been in their calendar.
    const oldest = this.returning ? 0 : BUSY_EVERY;
    if (this.returning) {
      this.compared.clear();
      this.lookedFor.clear();
    }
    this.returning = false;

    const attempt = async (work: Promise<void>): Promise<void> => {
      // One project's trouble is not the others'.
      await work.catch(() => undefined);
    };
    await attempt(this.findAgain(PLANS, this.phone.calendar));
    if (this.phone.reminders) await attempt(this.findAgain(TODOS, this.phone.reminders));
    for (const { id } of this.projects.all) {
      await attempt(this.compare(id, PLANS, this.phone.calendar));
      await attempt(this.copy(id, PLANS, this.phone.calendar));
      if (this.phone.reminders) {
        await attempt(this.compare(id, TODOS, this.phone.reminders));
        await attempt(this.copy(id, TODOS, this.phone.reminders));
      }
    }
    // After all of them: a plan from one project takes up time in the others.
    for (const { id } of this.projects.all) await attempt(this.publishBusy(id, oldest));
  }

  private report(id: string, what: CopyWhat, trouble: CopyTrouble | null): void {
    if (this.trouble(id, what) === trouble) return;
    if (trouble) this.troubles.set(`${what}:${id}`, trouble);
    else this.troubles.delete(`${what}:${id}`);
    this.onTrouble();
  }

  /** What keeps Mandalina from writing into this calendar or list, if anything. */
  private async obstacle(target: CopyTarget<never>, id: string): Promise<CopyTrouble | null> {
    if (!(await target.allowed())) return 'permission';
    const place = (await target.places()).find((one) => one.id === id);
    if (!place?.writable) return 'gone';
    return place.hidden ? 'hidden' : null;
  }

  // -- plans and to-dos ------------------------------------------------------

  private async copy<T extends EventItem | TaskItem>(
    id: string,
    kind: Kind<T>,
    target: CopyTarget<T>,
  ): Promise<void> {
    const project = this.projects.get(id);
    if (!project) return;
    const { settings } = project.phone;
    const place = kind.place(settings);
    if (!place) return this.report(id, kind.name, null);

    const records = kind.records(project);
    const work = kind.work(records, project.phone[kind.list], place, settings);
    const { write } = work;
    // Joined a moment ago: what is missing has not gone, it is still on its way.
    const isArriving = project.share?.rev === 0 && this.isTogether(id);
    const remove = work.remove.filter((copy) => !isArriving || records.some((record) => record.id === copy.id));
    const keyOf = (record: T): string => `${place}|${record.id}|${record.updatedAt}`;
    const todo = write.filter(({ record }) => !this.failed.has(keyOf(record)));
    if (todo.length === 0 && remove.length === 0) {
      return this.report(id, kind.name, write.length > 0 ? 'failed' : null);
    }

    const obstacle = await this.obstacle(target, place);
    if (obstacle) return this.report(id, kind.name, obstacle);

    for (const copy of remove) {
      // The others may still want an entry that their phone made: as long as
      // there is a plan, and in any case once this person is not with them.
      const isOver = !records.some((record) => record.id === copy.id);
      if (!copy.foreign || (isOver && this.isTogether(id))) await this.takeAway(target, copy);
    }
    this.projects.noteCopies(kind.list, [], remove);

    const strays = todo.some(({ existing }) => !existing)
      ? this.strays(kind, place, await target.ours(place, todo.map(({ record }) => kind.shown(record))).catch(() => []))
      : [];

    const written: DeviceCopy[] = [];
    const lost: DeviceCopy[] = [];
    const note = async (): Promise<void> => {
      // A plan deleted while it was being written has to go again.
      for (const copy of this.projects.noteCopies(kind.list, written.splice(0), lost.splice(0))) {
        if (!copy.foreign || this.isTogether(id)) await this.takeAway(target, copy);
      }
    };

    for (const { record, existing, note: copy } of todo) {
      // Left or deleted by now.
      if (!this.projects.get(id)) break;
      const was = kind.shown(record);
      const stray = existing ? null : take(strays, was);
      // In a copy that somebody kept of a project, the others' plans are still theirs.
      const foreign = isShared(project) || record.createdBy !== project.user.id;
      const known = existing ?? (stray && { ...copy, nativeId: stray.nativeId, foreign });
      try {
        const nativeId = await this.put(kind, target, place, record, known, settings);
        if (nativeId) written.push({ ...(nativeId === known?.nativeId ? known : {}), ...copy, nativeId, was });
        else if (existing) lost.push(existing);
      } catch {
        this.failed.add(keyOf(record));
      }
      if (written.length + lost.length >= NOTE_EVERY) await note();
    }
    await note();
    // An entry that is not on record would be taken for somebody else's.
    this.projects.flush();
    this.report(id, kind.name, write.some(({ record }) => this.failed.has(keyOf(record))) ? 'failed' : null);
  }

  /** Returns the entry's id, or null if there is no longer any point in one. */
  private async put<T>(
    kind: Kind<T>,
    target: CopyTarget<T>,
    place: string,
    record: T,
    known: Pick<DeviceCopy, 'nativeId' | 'was'> | null,
    settings: CalendarSettings,
  ): Promise<string | null> {
    this.changesIn(target);
    if (known) {
      if (await target.update(known.nativeId, record, settings, known.was)) return known.nativeId;
      // Deleted by hand. Changing the plan afterwards says it is still on, but
      // there is no reason to bring back what is over.
      if (!kind.ahead(record)) return null;
    }
    return target.create(place, record, settings);
  }

  /**
   * Entries that Mandalina made but has no record of.
   *
   * The app may have been closed in the middle of this, or deleted and
   * installed again, or two people may be copying into one family calendar.
   * Whatever the reason, taking over the entry that is there beats adding a
   * second one next to it.
   */
  private strays<T>(kind: Kind<T>, place: string, entries: readonly FoundEntry[]): FoundEntry[] {
    const known = new Set(this.onRecord(kind, place));
    return entries.filter((entry) => !known.has(entry.nativeId));
  }

  /**
   * Find everything again on a phone that was set up from a backup.
   *
   * What is on record are the ids of the old phone. A calendar can have another
   * one here, and so can the entries in it. Where they are only numbered, an id
   * can even belong to something else now. But all of it has come along with the
   * person's account, and says what it is.
   */
  private async findAgain<T extends EventItem | TaskItem>(kind: Kind<T>, target: CopyTarget<T>): Promise<void> {
    const used = new Set(
      this.projects.all.flatMap(({ phone }) => [
        ...kind.chosen(phone.settings).filter((id) => id !== null),
        ...phone[kind.list].map((copy) => copy.place),
      ]),
    );
    const key = [...used].sort().join();
    if (!key || this.lookedFor.get(kind.name) === key || !(await target.allowed())) return;

    const places = await target.places();
    const { placeNames } = this.projects;
    for (const id of used) {
      const same = places.filter((place) => place.id === id);
      const [place, another] = same.length > 0 ? same : places.filter((one) => one.name === placeNames[id]);
      // With two of that name, only the person can say which it was.
      if (!place || another) continue;
      if (place.id === id && !target.numbered) {
        this.projects.namePlace(id, place.name);
        continue;
      }
      const ids = await this.recount(kind, target, id, place.id);
      if (!ids) continue;
      this.projects.namePlace(place.id, place.name);
      if (place.id !== id || ids.size > 0) this.projects.renumber(kind.list, id, place.id, ids);
    }
    this.lookedFor.set(kind.name, key);
  }

  /**
   * The new ids of the entries that were in `from`, which should be `to` now, by
   * the ones on record. Null if there is nothing in there that was in the other.
   */
  private async recount<T extends EventItem | TaskItem>(
    kind: Kind<T>,
    target: CopyTarget<T>,
    from: string,
    to: string,
  ): Promise<Map<string, string> | null> {
    // As far back as entries are kept up to date, see calendarWork.ts.
    const lastWeek = Date.now() - 7 * DAY;
    const copied = this.projects.all.flatMap((project) => {
      const records = new Map(kind.records(project).map((record) => [record.id, record]));
      return project.phone[kind.list]
        .filter((copy) => copy.place === from)
        .map((copy) => {
          const record = records.get(copy.id);
          // It may have been changed by another phone since, or deleted.
          const shown = [...(copy.was ? [shownHere(copy.was)] : []), ...(record ? [kind.shown(record)] : [])];
          return { copy, shown, isAhead: record !== undefined && kind.ahead(record), projectId: project.id };
        })
        .filter(({ shown }) => shown.some(({ until }) => until === undefined || until >= lastWeek));
    });
    const ids = new Map<string, string>();
    if (copied.length === 0) return ids;

    const entries = await target.ours(to, copied.flatMap(({ shown }) => shown));
    const byId = new Map<string, FoundEntry[]>();
    for (const entry of entries) byId.set(entry.nativeId, [...(byId.get(entry.nativeId) ?? []), entry]);
    const known = new Set(from === to ? [] : this.onRecord(kind, to));
    const missing = copied.filter(({ copy, shown }) => {
      const itself = byId.get(copy.nativeId) ?? [];
      const isLike = (test: typeof says, looks: readonly Shown[]): boolean =>
        looks.some((one) => itself.some((entry) => test(entry, one)));
      const isStill =
        itself.length > 0 &&
        (!target.numbered ||
          isLike(says, shown) ||
          // Changed by hand, unless this is what another one looks like.
          (isLike(resembles, shown) && !copied.some((other) => isLike(says, other.shown))));
      if (isStill) known.add(copy.nativeId);
      return !isStill;
    });

    // With most of them in place this is the same phone as ever. What is missing
    // has been deleted, and what looks the same may be somebody else's, which is
    // for compare() to see.
    const isSamePhone = from === to && missing.length < copied.length / 2;
    const strays = entries.filter((entry) => !known.has(entry.nativeId));
    for (const { copy, shown, projectId } of missing) {
      if (isSamePhone && this.isTogether(projectId)) continue;
      const entry = take(strays, ...shown);
      if (entry) ids.set(copy.nativeId, entry.nativeId);
    }
    const isSame = ids.size > 0 || missing.length < copied.length || !missing.some(({ isAhead }) => isAhead);
    return from === to || isSame ? ids : null;
  }

  private onRecord<T>(kind: Kind<T>, place: string): string[] {
    return this.projects.all
      .flatMap((project) => project.phone[kind.list])
      .filter((copy) => copy.place === place)
      .map((copy) => copy.nativeId);
  }

  /**
   * See what has become of a shared project's entries in the calendar.
   *
   * It may be a family calendar that the others copy into as well. One entry
   * does for everybody, and whoever comes second takes over the one that is
   * there. That leaves two things to put right. Two phones may have written the
   * same plan at the same moment, before either could see the other's entry. And
   * somebody who leaves the project takes the entries their phone made along.
   */
  private async compare<T extends EventItem | TaskItem>(
    id: string,
    kind: Kind<T>,
    target: CopyTarget<T>,
  ): Promise<void> {
    const project = this.projects.get(id);
    const place = project && kind.place(project.phone.settings);
    if (!project || !place || !this.isTogether(id)) return;
    if (Date.now() - (this.compared.get(`${kind.name}:${id}`) ?? 0) < COMPARE_EVERY) return;

    const ahead = new Map(kind.records(project).filter(kind.ahead).map((record) => [record.id, record]));
    const copies = project.phone[kind.list].filter((copy) => copy.place === place && ahead.has(copy.id));
    if (copies.length === 0) return;
    if (await this.obstacle(target, place)) return;
    this.compared.set(`${kind.name}:${id}`, Date.now());

    const entries = await target.ours(place, copies.map((copy) => kind.shown(ahead.get(copy.id)!)));
    const there = new Set(entries.map((entry) => entry.nativeId));
    const strays = this.strays(kind, place, entries);
    const taken: DeviceCopy[] = [];
    const gone: DeviceCopy[] = [];

    for (const copy of copies) {
      const record = ahead.get(copy.id)!;
      const isThere = there.has(copy.nativeId);
      if (isThere && (copy.foreign || !this.makesWay(project, record))) continue;

      const was = kind.shown(record);
      const other = take(strays, was);
      if (other) {
        if (isThere) await this.takeAway(target, copy);
        // Not written by this phone yet, so without the alarm its owner wants.
        taken.push({ ...copy, nativeId: other.nativeId, version: 0, foreign: true, was });
      } else if (!isThere && copy.foreign) {
        gone.push(copy);
      }
    }
    this.projects.noteCopies(kind.list, taken, gone);
  }

  /** Whether there are others whose phones look after the same plans. */
  private isTogether(id: string): boolean {
    return Boolean(this.projects.get(id)?.share) && !this.projects.link(id).shutOut;
  }

  /**
   * Whether it is this phone's entry that goes if a plan is in there twice.
   *
   * Never on the phone of whoever added the plan. The others take turns, or two
   * of them might make way for each other.
   */
  private makesWay(project: Project, record: EventItem | TaskItem): boolean {
    if (record.createdBy === project.user.id) return false;
    const others = project.members.map((member) => member.id).filter((id) => id !== record.createdBy);
    return Date.now() - record.updatedAt >= others.sort().indexOf(project.user.id) * TURN;
  }

  private async empty<T extends EventItem | TaskItem>(
    kind: Kind<T>,
    target: CopyTarget<T>,
    project: Project,
  ): Promise<void> {
    const ahead = new Set(kind.records(project).filter(kind.ahead).map((record) => record.id));
    const copies = project.phone[kind.list].filter((copy) => ahead.has(copy.id) && !copy.foreign);
    if (copies.length === 0 || !(await target.allowed())) return;
    for (const copy of copies) await this.takeAway(target, copy);
  }

  private async takeAway<T>(target: CopyTarget<T>, { nativeId, place, was }: DeviceCopy): Promise<void> {
    this.changesIn(target);
    // Gone already is just as good.
    await target.remove(nativeId, place, was).catch(() => undefined);
  }

  private changesIn(app: object): void {
    if (app === this.phone.calendar) this.changes++;
  }

  // -- busy times ------------------------------------------------------------

  /**
   * Tell the others in a shared project when this person is busy, as far as
   * they have chosen to.
   */
  private async publishBusy(id: string, oldest: number): Promise<void> {
    const project = this.projects.get(id);
    if (!project || !this.isTogether(id)) return this.report(id, 'busy', null);
    const { calendar } = this.phone;
    const { availabilityCalendarIds: chosen, shareBusyTitles } = project.phone.settings;

    const mine = (from: Project): BusyBlock[] =>
      (Object.values(from.entities.busyBlocks) as unknown as BusyBlock[]).filter(
        (block) => block.ownerId === from.user.id,
      );

    const withdraw = (): void => {
      this.published.delete(id);
      this.projects.edit(id, 'busyBlocks', [], mine(project).map((block) => block.id));
      this.report(id, 'busy', null);
    };
    if (chosen.length === 0) return withdraw();

    const choices = JSON.stringify([chosen, shareBusyTitles]);
    const now = Date.now();
    const { changes } = this;
    const last = this.published.get(id);
    if (last?.choices === choices && last.changes === changes && now - last.at < oldest) return;
    // Whoever takes the calendar away from Mandalina does not want it shown to others.
    if (await calendar.refused()) return withdraw();

    const isAllowed = await calendar.allowed();
    const places = new Map((isAllowed ? await calendar.places() : []).map((place) => [place.id, place]));
    const missing = chosen.filter((one) => !places.has(one));
    const hidden = chosen.filter((one) => places.get(one)?.hidden);
    const open = chosen.filter((one) => places.has(one) && !hidden.includes(one));

    // From a little earlier, so that something going on right now still counts.
    const window = { windowStart: now - DAY, windowEnd: now + BUSY_AHEAD };
    const found = open.length > 0 ? await calendar.busy(open, window.windowStart, window.windowEnd) : [];

    // Read again: looking through a calendar takes a moment.
    const current = this.projects.get(id);
    if (!current) return;
    this.report(id, 'busy', missing.length === 0 ? null : isAllowed ? 'gone' : 'permission');
    const before = current.phone.missedSince ?? null;
    const missedSince = missing.length === 0 ? null : (before ?? now);
    if (missedSince !== before) this.projects.setOnThisPhone(id, { missedSince });

    // What was last said about a calendar that cannot be looked into is better
    // than nothing. On a new phone that is only so for a while.
    const isRecent = missedSince !== null && now - missedSince < BUSY_KEPT;
    const unseen = new Set([...hidden, ...(isRecent ? missing : [])].map(nativePlace));
    for (const one of open) unseen.delete(nativePlace(one));
    const kept = mine(current).filter(
      (block) => unseen.has(block.sourceCalendarId ?? '') && block.endsAt > window.windowStart,
    );
    const blocks = [...this.forOthers(current, found), ...kept].map((block) => ({
      ...block,
      label: shareBusyTitles ? (block.label ?? null) : null,
    }));

    const { write, remove } = planBusyUpdate(current.user.id, mine(current), { ...window, blocks });
    this.projects.edit(id, 'busyBlocks', write, remove.map((block) => block.id));
    this.published.set(id, { choices, changes, at: now });
  }

  /**
   * What the others in a project may know about what is in this calendar.
   *
   * The project's own plans are in there too, and everybody has those. But an
   * entry that somebody has moved in their calendar, or made to repeat, takes up
   * time that the others know nothing of. So do plans from elsewhere, only that
   * nobody here is told what they are, whatever this person has chosen for their
   * own appointments.
   */
  private forOthers(project: Project, entries: readonly BusyEntry[]): CalendarBlock[] {
    const records = PLANS.records(project);
    const plans = new Set(records.map((plan) => `${plan.startsAt} ${plan.title}`));
    const startOf = new Map(records.map((plan) => [plan.id, plan.startsAt]));
    const here = new Map(project.phone.calendarCopies.map((copy) => [copy.nativeId, startOf.get(copy.id)]));
    const elsewhere = new Set(
      this.projects.all
        .filter(({ id }) => id !== project.id)
        .flatMap(({ phone }) => phone.calendarCopies.map((copy) => copy.nativeId)),
    );

    return entries.flatMap(({ ours = false, ...block }) => {
      const id = block.externalId ?? '';
      const saysSo = plans.has(`${block.startsAt} ${block.label}`);
      // What is on record may be something else by now, see recount(), and what
      // somebody else's phone has written is not on record.
      const isPlan = here.has(id) ? here.get(id) === block.startsAt && (ours || saysSo) : ours && saysSo;
      if (isPlan) return [];
      return [ours || elsewhere.has(id) ? { ...block, label: null } : block];
    });
  }
}
