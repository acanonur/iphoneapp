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
}

/** A calendar app or a reminders app, as far as Hane needs one. */
export interface CopyTarget<T> {
  /** Whether Hane may use it. Must not ask. */
  allowed(): Promise<boolean>;
  /** Ids of the calendars or lists that can be written to. */
  places(): Promise<string[]>;
  /** What Hane has put in `place`, at least around the time of these records. */
  ours(place: string, records: readonly T[]): Promise<FoundEntry[]>;
  create(place: string, record: T, settings: CalendarSettings): Promise<string>;
  /** Throws if the entry is not there any more. */
  update(nativeId: string, record: T, settings: CalendarSettings): Promise<void>;
  remove(nativeId: string): Promise<void>;
}

export interface PhoneCalendar extends CopyTarget<EventItem> {
  /** What is in these calendars between two moments, titles included. */
  busy(calendarIds: readonly string[], from: number, to: number): Promise<CalendarBlock[]>;
}

/** Why plans or to-dos are not where the person asked for them to be. */
export type CopyTrouble = 'permission' | 'gone' | 'failed';

/** What is different between plans and to-dos. */
interface Kind<T> {
  name: 'calendar' | 'reminders';
  list: 'calendarCopies' | 'reminderCopies';
  records(project: Project): T[];
  place(settings: CalendarSettings): string | null;
  work(records: readonly T[], copies: readonly DeviceCopy[], place: string): CopyWork<T>;
  at(record: T): number | null;
  /** Still to come, or still to do. */
  ahead(record: T): boolean;
}

const PLANS: Kind<EventItem> = {
  name: 'calendar',
  list: 'calendarCopies',
  records: (project) => Object.values(project.entities.events) as unknown as EventItem[],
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

function take<T>(list: T[], matches: (item: T) => boolean): T | null {
  const index = list.findIndex(matches);
  return index < 0 ? null : list.splice(index, 1)[0]!;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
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
  /** When a project's busy times were last published, and with what choices. */
  private readonly published = new Map<string, { choices: string; at: number }>();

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
    this.returning = false;

    const attempt = async (work: Promise<void>): Promise<void> => {
      // One project's trouble is not the others'.
      await work.catch(() => undefined);
    };
    for (const { id } of this.projects.all) {
      await attempt(this.copy(id, PLANS, this.phone.calendar));
      if (this.phone.reminders) await attempt(this.copy(id, TODOS, this.phone.reminders));
      await attempt(this.publishBusy(id, oldest));
    }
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

    const { write, remove } = kind.work(kind.records(project), project.phone[kind.list], place);
    const keyOf = (record: T): string => `${place}|${record.id}|${record.updatedAt}`;
    const todo = write.filter(({ record }) => !this.failed.has(keyOf(record)));
    if (todo.length === 0 && remove.length === 0) {
      return this.report(id, kind.name, write.length > 0 ? 'failed' : null);
    }

    if (!(await target.allowed())) return this.report(id, kind.name, 'permission');
    if (!(await target.places()).includes(place)) return this.report(id, kind.name, 'gone');

    for (const { nativeId } of remove) await this.takeAway(target, nativeId);
    this.projects.noteCopies(kind.list, [], remove);

    const strays = todo.some(({ existing }) => !existing)
      ? await this.strays(kind, target, place, todo.map(({ record }) => record))
      : [];

    const written: DeviceCopy[] = [];
    const lost: DeviceCopy[] = [];
    const note = async (): Promise<void> => {
      // A plan deleted while it was being written has to go again.
      const homeless = this.projects.noteCopies(kind.list, written.splice(0), lost.splice(0));
      for (const { nativeId } of homeless) await this.takeAway(target, nativeId);
    };

    for (const { record, existing } of todo) {
      const known =
        existing ?? take(strays, (entry) => entry.title === record.title && entry.at === kind.at(record));
      try {
        const nativeId = await this.put(kind, target, place, record, known?.nativeId ?? null, settings);
        if (nativeId) written.push({ id: record.id, nativeId, place, version: record.updatedAt });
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
    if (known) {
      try {
        await target.update(known, record, settings);
        return known;
      } catch {
        // Deleted by hand. Changing the plan afterwards says it is still on,
        // but there is no reason to bring back what is over.
        if (!kind.ahead(record)) return null;
      }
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
  private async strays<T>(
    kind: Kind<T>,
    target: CopyTarget<T>,
    place: string,
    records: readonly T[],
  ): Promise<FoundEntry[]> {
    const known = new Set(this.projects.all.flatMap((project) => project.phone[kind.list].map((copy) => copy.nativeId)));
    try {
      return (await target.ours(place, records)).filter((entry) => !known.has(entry.nativeId));
    } catch {
      return [];
    }
  }

  private async empty<T extends EventItem | TaskItem>(
    kind: Kind<T>,
    target: CopyTarget<T>,
    project: Project,
  ): Promise<void> {
    const ahead = new Set(kind.records(project).filter(kind.ahead).map((record) => record.id));
    const copies = project.phone[kind.list].filter((copy) => ahead.has(copy.id));
    if (copies.length === 0 || !(await target.allowed())) return;
    for (const { nativeId } of copies) await this.takeAway(target, nativeId);
  }

  private async takeAway<T>(target: CopyTarget<T>, nativeId: string): Promise<void> {
    // Gone already is just as good.
    await target.remove(nativeId).catch(() => undefined);
  }

  // -- busy times ------------------------------------------------------------

  /**
   * Tell the others in a shared project when this person is busy, as far as
   * they have chosen to.
   */
  private async publishBusy(id: string, oldest: number): Promise<void> {
    const project = this.projects.get(id);
    if (!project || !isShared(project) || this.projects.link(id).shutOut) return;
    const { availabilityCalendarIds, shareBusyTitles } = project.phone.settings;

    const mine = (from: Project): BusyBlock[] =>
      (Object.values(from.entities.busyBlocks) as unknown as BusyBlock[]).filter(
        (block) => block.ownerId === from.user.id,
      );

    if (availabilityCalendarIds.length === 0) {
      // Not sharing, or not any more.
      this.published.delete(id);
      return this.projects.edit(id, 'busyBlocks', [], mine(project).map((block) => block.id));
    }

    const choices = JSON.stringify([availabilityCalendarIds, shareBusyTitles]);
    const now = Date.now();
    const last = this.published.get(id);
    if (last?.choices === choices && now - last.at < oldest) return;
    if (!(await this.phone.calendar.allowed())) return;

    // From a little earlier, so that something going on right now still counts.
    const window = { windowStart: now - DAY, windowEnd: now + BUSY_AHEAD };
    const found = await this.phone.calendar.busy(availabilityCalendarIds, window.windowStart, window.windowEnd);

    // Read again: looking through a calendar takes a moment.
    const current = this.projects.get(id);
    if (!current) return;
    // The project's own plans are in there too, and everybody has those.
    const own = new Set(current.phone.calendarCopies.map((copy) => copy.nativeId));
    const blocks = found
      .filter((block) => !(block.externalId && own.has(block.externalId)))
      .map((block) => ({ ...block, label: shareBusyTitles ? (block.label ?? null) : null }));

    const { write, remove } = planBusyUpdate(current.user.id, mine(current), { ...window, blocks });
    this.projects.edit(id, 'busyBlocks', write, remove.map((block) => block.id));
    this.published.set(id, { choices, at: now });
  }
}
