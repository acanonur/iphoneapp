/**
 * Keeping the phone's calendar and reminders in line with Hane.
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
  type CalendarSettings,
  type CopyWork,
  type DeviceCopy,
} from './calendarWork.js';
import { isShared, type Project, type Projects } from './projects.js';
import type { BusyBlock, EventItem, TaskItem } from './types.js';

/** Something in the phone's calendar or reminders that Hane put there. */
export interface FoundEntry {
  nativeId: string;
  title: string;
  /** When it begins or is due. */
  at: number | null;
  /** A reminder that has been ticked off. */
  done?: boolean;
}

/** A calendar app or a reminders app, as far as Hane needs one. */
export interface CopyTarget<T> {
  /** Whether Hane may use it. Must not ask. */
  allowed(): Promise<boolean>;
  /** Ids of the calendars or lists that can be written to, and looked into. */
  places(): Promise<string[]>;
  /** What Hane has put in `place`, at least around the time of these records. */
  ours(place: string, records: readonly T[]): Promise<FoundEntry[]>;
  create(place: string, record: T, settings: CalendarSettings): Promise<string>;
  /** Returns false if the entry is not there any more. */
  update(nativeId: string, record: T, settings: CalendarSettings): Promise<boolean>;
  remove(nativeId: string, place: string): Promise<void>;
  /**
   * Which of these are switched off in the calendar app, by the id that their
   * busy times carry. Android does not say what is in such a calendar.
   */
  hidden?(places: readonly string[]): Promise<string[]>;
}

/** Something in the phone's calendar that takes up time. */
export interface BusyEntry extends CalendarBlock {
  /** Whether Hane has put it there, be it on this phone or on another. */
  ours?: boolean;
}

export interface PhoneCalendar extends CopyTarget<EventItem> {
  /** Entries are only numbered, as on Android, and have other numbers on another phone. */
  numbered?: boolean;
  /** Whether the person has said no, as opposed to never having been asked. */
  refused(): Promise<boolean>;
  /**
   * What is in these calendars between two moments, titles included, or null if
   * none of them is on this phone.
   */
  busy(calendarIds: readonly string[], from: number, to: number): Promise<BusyEntry[] | null>;
}

/** Why plans or to-dos are not where the person asked for them to be. */
export type CopyTrouble = 'permission' | 'gone' | 'hidden' | 'failed';

/** What is different between plans and to-dos. */
interface Kind<T> {
  name: 'calendar' | 'reminders';
  list: 'calendarCopies' | 'reminderCopies';
  records(project: Project): T[];
  place(settings: CalendarSettings): string | null;
  work(
    records: readonly T[],
    copies: readonly DeviceCopy[],
    place: string,
    settings: CalendarSettings,
  ): CopyWork<T>;
  at(record: T): number | null;
  /** Still to come, or still to do. */
  ahead(record: T): boolean;
}

const PLANS: Kind<EventItem> = {
  name: 'calendar',
  list: 'calendarCopies',
  records: (project) => (Object.values(project.entities.events) as unknown as EventItem[]).map(planHere),
  place: (settings) => settings.calendarId,
  work: pendingCalendarWork,
  at: (event) => event.startsAt,
  ahead: (event) => event.endsAt >= Date.now(),
};

const TODOS: Kind<TaskItem> = {
  name: 'reminders',
  list: 'reminderCopies',
  records: (project) => Object.values(project.entities.tasks) as unknown as TaskItem[],
  place: (settings) => settings.reminderListId,
  work: pendingReminderWork,
  at: (task) => task.dueAt,
  ahead: (task) => !task.done,
};

/** How many entries to write before putting them on record. */
const NOTE_EVERY = 25;

const MINUTE = 60_000;
/** A to-do without an hour is one second past nine, and an app that shows no seconds may not keep them. */
const minuteOf = (at: number | null): number | null => at && Math.floor(at / MINUTE);

/**
 * Find the entry that was made from a record like this, and take it off the
 * list. With an id, only that one will do.
 */
function take<T extends EventItem | TaskItem>(
  kind: Kind<T>,
  entries: FoundEntry[],
  record: T,
  nativeId?: string,
): FoundEntry | null {
  const index = entries.findIndex(
    (entry) =>
      !entry.done &&
      entry.title === record.title &&
      minuteOf(entry.at) === minuteOf(kind.at(record)) &&
      (nativeId === undefined || entry.nativeId === nativeId),
  );
  return index < 0 ? null : entries.splice(index, 1)[0]!;
}

const DAY = 24 * 60 * MINUTE;
/** How often to compare notes with a calendar that others may write to as well. */
const COMPARE_EVERY = 5 * MINUTE;
/** How long one phone waits for the other to make way before it does so itself. */
const TURN = 10 * MINUTE;
/** How far ahead busy times are published. Two months covers any real planning. */
const BUSY_AHEAD = 60 * DAY;
/** How old published busy times may get while the app is open, … */
const BUSY_EVERY = 30 * MINUTE;
/** … and when somebody comes back to it, perhaps from their calendar. */
const BUSY_ON_RETURN = 5 * MINUTE;

export class DeviceCopies {
  private tail: Promise<void> = Promise.resolve();
  private next: Promise<void> | null = null;
  private returning = false;

  /** Versions of records that could not be written, so as not to keep trying. */
  private readonly failed = new Set<string>();
  private readonly troubles = new Map<string, CopyTrouble>();
  /** When a project's entries were last compared with what is in the calendar. */
  private readonly compared = new Map<string, number>();
  /** Whether the numbers on record were checked since somebody came back. */
  private counted = false;
  /** When a project's busy times were last published, with what choices, and after how many changes. */
  private readonly published = new Map<string, { choices: string; changes: number; at: number }>();
  /** How often Hane has changed something in the phone's calendar. */
  private changes = 0;

  constructor(
    private readonly projects: Projects,
    private readonly phone: { calendar: PhoneCalendar; reminders?: CopyTarget<TaskItem> | null },
    private readonly onTrouble: () => void = () => undefined,
  ) {}

  trouble(projectId: string, kind: 'calendar' | 'reminders'): CopyTrouble | null {
    return this.troubles.get(`${kind}:${projectId}`) ?? null;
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
    const oldest = this.returning ? BUSY_ON_RETURN : BUSY_EVERY;
    if (this.returning) {
      this.compared.clear();
      this.counted = false;
    }
    this.returning = false;

    const attempt = async (work: Promise<void>): Promise<void> => {
      // One project's trouble is not the others'.
      await work.catch(() => undefined);
    };
    await attempt(this.recount());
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

  private report(id: string, kind: 'calendar' | 'reminders', trouble: CopyTrouble | null): void {
    if (this.trouble(id, kind) === trouble) return;
    if (trouble) this.troubles.set(`${kind}:${id}`, trouble);
    else this.troubles.delete(`${kind}:${id}`);
    this.onTrouble();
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
    const remove = project.share?.rev === 0 ? [] : work.remove;
    const keyOf = (record: T): string => `${place}|${record.id}|${record.updatedAt}`;
    const todo = write.filter(({ record }) => !this.failed.has(keyOf(record)));
    if (todo.length === 0 && remove.length === 0) {
      return this.report(id, kind.name, write.length > 0 ? 'failed' : null);
    }

    if (!(await target.allowed())) return this.report(id, kind.name, 'permission');
    if (!(await target.places()).includes(place)) {
      const isHidden = Boolean((await target.hidden?.([place]))?.length);
      return this.report(id, kind.name, isHidden ? 'hidden' : 'gone');
    }

    for (const copy of remove) {
      // The others may still want an entry that their phone made: as long as
      // there is a plan, and in any case once this person is not with them.
      const isOver = !records.some((record) => record.id === copy.id);
      if (!copy.foreign || (isOver && this.isTogether(id))) await this.takeAway(target, copy);
    }
    this.projects.noteCopies(kind.list, [], remove);

    const strays = todo.some(({ existing }) => !existing)
      ? this.strays(kind, place, await target.ours(place, todo.map(({ record }) => record)).catch(() => []))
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
      const stray = existing ? null : take(kind, strays, record);
      // In a copy that somebody kept of a project, the others' plans are still theirs.
      const foreign = isShared(project) || record.createdBy !== project.user.id;
      const known = existing ?? (stray && { ...copy, nativeId: stray.nativeId, foreign });
      try {
        const nativeId = await this.put(kind, target, place, record, known?.nativeId ?? null, settings);
        if (nativeId) written.push({ ...(nativeId === known?.nativeId ? known : {}), ...copy, nativeId });
        else if (existing) lost.push(existing);
      } catch {
        this.failed.add(keyOf(record));
      }
      if (written.length + lost.length >= NOTE_EVERY) await note();
    }
    await note();
    this.report(id, kind.name, write.some(({ record }) => this.failed.has(keyOf(record))) ? 'failed' : null);
  }

  /** Returns the entry's id, or null if there is no longer any point in one. */
  private async put<T>(
    kind: Kind<T>,
    target: CopyTarget<T>,
    place: string,
    record: T,
    known: string | null,
    settings: CalendarSettings,
  ): Promise<string | null> {
    this.changesIn(target);
    if (known) {
      if (await target.update(known, record, settings)) return known;
      // Deleted by hand. Changing the plan afterwards says it is still on, but
      // there is no reason to bring back what is over.
      if (!kind.ahead(record)) return null;
    }
    return target.create(place, record, settings);
  }

  /**
   * Entries that Hane made but has no record of.
   *
   * The app may have been closed in the middle of this, or deleted and
   * installed again, or two people may be copying into one family calendar.
   * Whatever the reason, taking over the entry that is there beats adding a
   * second one next to it.
   */
  private strays<T>(kind: Kind<T>, place: string, entries: readonly FoundEntry[]): FoundEntry[] {
    const known = new Set(
      this.projects.all
        .flatMap((project) => project.phone[kind.list])
        .filter((copy) => copy.place === place)
        .map((copy) => copy.nativeId),
    );
    return entries.filter((entry) => !known.has(entry.nativeId));
  }

  /**
   * Find the entries again on a phone that was set up from a backup.
   *
   * Where they are only numbered, the numbers on record are then those of the
   * old phone and belong to something else here. But the entries have come along
   * with the person's account, and they say which plan each was made from.
   */
  private async recount(): Promise<void> {
    const { calendar } = this.phone;
    if (!calendar.numbered || this.counted || !(await calendar.allowed())) return;

    // As far back as entries are kept up to date, see calendarWork.ts.
    const lastWeek = Date.now() - 7 * DAY;
    for (const place of await calendar.places()) {
      const copied = this.projects.all.flatMap((project) => {
        const plans = new Map(PLANS.records(project).map((plan) => [plan.id, plan]));
        return project.phone.calendarCopies
          .filter((copy) => copy.place === place && (plans.get(copy.id)?.endsAt ?? 0) >= lastWeek)
          .map((copy) => ({ copy, plan: plans.get(copy.id)! }));
      });
      if (copied.length === 0) continue;

      const entries = await calendar.ours(place, copied.map(({ plan }) => plan));
      const missing = copied.filter(({ copy, plan }) => !take(PLANS, entries, plan, copy.nativeId));
      const found = missing.flatMap(({ copy, plan }) => {
        const entry = take(PLANS, entries, plan);
        return entry ? [{ ...copy, nativeId: entry.nativeId }] : [];
      });
      // Whatever else was on record under these numbers is not what they are now.
      this.projects.noteCopies(PLANS.list, found, found);
    }
    this.counted = true;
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
    if (!(await target.allowed()) || !(await target.places()).includes(place)) return;
    this.compared.set(`${kind.name}:${id}`, Date.now());

    const entries = await target.ours(place, copies.map((copy) => ahead.get(copy.id)!));
    const there = new Set(entries.map((entry) => entry.nativeId));
    const strays = this.strays(kind, place, entries);
    const taken: DeviceCopy[] = [];
    const gone: DeviceCopy[] = [];

    for (const copy of copies) {
      const record = ahead.get(copy.id)!;
      const isThere = there.has(copy.nativeId);
      if (isThere && (copy.foreign || !this.makesWay(project, record))) continue;

      const other = take(kind, strays, record);
      if (other) {
        if (isThere) await this.takeAway(target, copy);
        // Not written by this phone yet, so without the alarm its owner wants.
        taken.push({ ...copy, nativeId: other.nativeId, version: 0, foreign: isThere || copy.foreign });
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

  private async takeAway<T>(target: CopyTarget<T>, { nativeId, place }: DeviceCopy): Promise<void> {
    this.changesIn(target);
    // Gone already is just as good.
    await target.remove(nativeId, place).catch(() => undefined);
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
    if (!project || !this.isTogether(id)) return;
    const { availabilityCalendarIds, shareBusyTitles } = project.phone.settings;

    const mine = (from: Project): BusyBlock[] =>
      (Object.values(from.entities.busyBlocks) as unknown as BusyBlock[]).filter(
        (block) => block.ownerId === from.user.id,
      );

    const withdraw = (): void => {
      this.published.delete(id);
      this.projects.edit(id, 'busyBlocks', [], mine(project).map((block) => block.id));
    };
    if (availabilityCalendarIds.length === 0) return withdraw();

    const choices = JSON.stringify([availabilityCalendarIds, shareBusyTitles]);
    const now = Date.now();
    const { changes } = this;
    const last = this.published.get(id);
    if (last?.choices === choices && last.changes === changes && now - last.at < oldest) return;
    // Whoever takes the calendar away from Hane does not want it shown to others.
    if (await this.phone.calendar.refused()) return withdraw();
    if (!(await this.phone.calendar.allowed())) return;

    // From a little earlier, so that something going on right now still counts.
    const window = { windowStart: now - DAY, windowEnd: now + BUSY_AHEAD };
    const found = await this.phone.calendar.busy(availabilityCalendarIds, window.windowStart, window.windowEnd);
    const hidden = new Set(await this.phone.calendar.hidden?.(availabilityCalendarIds));

    // Read again: looking through a calendar takes a moment.
    const current = this.projects.get(id);
    // On a new phone they have to be chosen again. Until then, what the old one
    // said is better than nothing.
    if (!current || !found) return;
    // The same goes for a calendar that is switched off and cannot be looked into.
    const unseen = mine(current).filter(
      (block) => hidden.has(block.sourceCalendarId ?? '') && block.endsAt > window.windowStart,
    );
    const blocks = [...this.forOthers(current, found), ...unseen].map((block) => ({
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
   * The project's own plans are in there too, and everybody has those. Plans
   * from elsewhere take up time as well, but nobody here is told what they are,
   * whatever this person has chosen for their own appointments.
   */
  private forOthers(project: Project, entries: readonly BusyEntry[]): CalendarBlock[] {
    const onRecord = ({ phone }: Project): string[] => phone.calendarCopies.map((copy) => copy.nativeId);
    const here = new Set(onRecord(project));
    const elsewhere = new Set(this.projects.all.filter(({ id }) => id !== project.id).flatMap(onRecord));
    const plans = new Set(PLANS.records(project).map((plan) => `${plan.startsAt} ${plan.title}`));

    return entries.flatMap(({ ours = false, ...block }) => {
      const id = block.externalId ?? '';
      const saysSo = plans.has(`${block.startsAt} ${block.label}`);
      // What is on record may be something else by now, see recount(), and what
      // somebody else's phone has written is not on record.
      if (here.has(id) ? ours || saysSo : ours && saysSo) return [];
      return [ours || elsewhere.has(id) ? { ...block, label: null } : block];
    });
  }
}
