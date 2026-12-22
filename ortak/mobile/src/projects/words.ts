/** Putting projects, people, plans and problems into words. */

import { ApiError } from '../../../shared/src/client.js';
import { isShared, type Link, type Project } from '../../../shared/src/projects.js';
import type { SearchHit } from '../../../shared/src/search.js';
import type { EventItem } from '../../../shared/src/types.js';
import { clockTime, relativeDay } from '../ui/theme.js';

/** "1 plan", "3 plans". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Ada", "Ada and Deniz", "Ada, Deniz and 3 others". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ');
  const rest = names.length === 3 ? names[2]! : `${names.length - 2} others`;
  return `${names[0]}, ${names[1]} and ${rest}`;
}

/** "09:00–10:00" */
export function hoursOf(plan: Pick<EventItem, 'startsAt' | 'endsAt' | 'allDay'>): string {
  return plan.allDay ? 'all day' : `${clockTime(plan.startsAt)}–${clockTime(plan.endsAt)}`;
}

/** "Dentist · Friday, 09:00–10:00 · Clinic" */
export function describePlan(
  plan: Pick<EventItem, 'title' | 'startsAt' | 'endsAt' | 'allDay' | 'location'>,
): string {
  return [plan.title, `${relativeDay(plan.startsAt)}, ${hoursOf(plan)}`, plan.location]
    .filter(Boolean)
    .join(' · ');
}

/** Who a project is with, in one line. */
export function describeProject(project: Project, link: Link): string {
  if (project.personal) return 'Only you, on this phone';
  if (!isShared(project)) return 'Only on this phone so far';
  if (link.shutOut) return 'You are not in it any more';
  const others = project.members.filter((member) => member.id !== project.user.id);
  return others.length > 0 ? `With ${nameList(others.map((member) => member.name))}` : 'Nobody else has joined yet';
}

/** "Ben · Weekend trip": who wrote an archived message, and in which chat. */
export function saidIn({ title: chat, context }: Pick<SearchHit, 'title' | 'context'>): string {
  return [context.slice(0, -chat.length).trim(), chat].filter(Boolean).join(' · ');
}

/** What went wrong, for the person it went wrong for. */
export function explain(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : String(error);
  if (error.status === 0) return 'There is no connection right now. Try again in a moment.';
  if (error.status === 429) {
    // With a code, it is about this person. Without one, the service has had
    // more to do today than it can, which is nobody's fault in particular.
    return error.code
      ? 'That was a lot of tries in a row. Wait a minute, then try again.'
      : 'There is too much going on at the other end. Try again later.';
  }
  if (error.status >= 500) return 'Something went wrong at the other end. Try again in a moment.';
  return error.message;
}
