/**
 * Putting together what two people have written in the same text.
 *
 * Both started from the same version of a note and changed it, at the same
 * moment or while one of them had no reception. Going line by line, each change
 * is made to the version they started from. Where both have changed the same
 * lines, both of their versions stay, one after the other: tidying up takes a
 * moment, and what is gone cannot be typed again by somebody who has not seen
 * that it was there.
 */

/** Some lines that were replaced by others. */
interface Change {
  /** The first line that went, or the one that the new lines were put before. */
  from: number;
  /** The first line after it that stayed. */
  to: number;
  lines: string[];
}

/** Beyond that, comparing every line with every other would take too long. */
const MOST_COMPARISONS = 1_000_000;

/** A line with something in it says more about where we are than any number of empty ones. */
const weight = (line: string): number => (line.trim() === '' ? 1 : 2000);

/** What has to be done to `before` to make it `after`. */
function changes(before: readonly string[], after: readonly string[]): Change[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  const shorter = Math.min(before.length, after.length) - start;
  while (end < shorter && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;

  const old = before.slice(start, before.length - end);
  const now = after.slice(start, after.length - end);
  if (old.length === 0 && now.length === 0) return [];
  if (old.length * now.length > MOST_COMPARISONS) return [{ from: start, to: start + old.length, lines: now }];

  // How much the rest of both has in common, from every pair of places.
  const width = now.length + 1;
  const common = new Uint32Array((old.length + 1) * width);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) {
      common[i * width + j] =
        old[i] === now[j]
          ? common[(i + 1) * width + j + 1]! + weight(now[j]!)
          : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
    }
  }

  const found: Change[] = [];
  let open: Change | null = null;
  let i = 0;
  let j = 0;
  while (i < old.length || j < now.length) {
    if (i < old.length && j < now.length && old[i] === now[j]) {
      open = null;
      i++;
      j++;
      continue;
    }
    if (!open) {
      open = { from: start + i, to: start + i, lines: [] };
      found.push(open);
    }
    const goes =
      j === now.length || (i < old.length && common[(i + 1) * width + j]! >= common[i * width + j + 1]!);
    if (goes) open.to = start + ++i;
    else open.lines.push(now[j++]!);
  }
  return found;
}

/** Whether two changes are about the same place, the second not beginning before the first. */
function collide(first: Change, second: Change): boolean {
  return second.from < first.to || (second.from === first.from && second.to === first.to);
}

/** Whether everything that is written in `part` is in `whole` as well, in the same order. */
function isIn(part: readonly string[], whole: readonly string[]): boolean {
  const written = part.filter((line) => line.trim() !== '');
  let found = 0;
  for (const line of whole) if (line === written[found]) found++;
  return written.length > 0 && found === written.length;
}

/** The nearest one above a place that has something in it. */
function lineAbove(lines: readonly string[], place: number): string | undefined {
  let above = place - 1;
  while (above >= 0 && lines[above]!.trim() === '') above--;
  return lines[above];
}

/**
 * What both have written in the same place, one after the other.
 *
 * It is there once as far as they began alike, or if one of them has it all.
 * But two people can both have written a list there with "Socks" in it, and
 * then it has to stay in both of them.
 */
function oneAfterTheOther(first: string[], second: string[]): string[] {
  if (isIn(second, first)) return first;
  if (isIn(first, second)) return second;
  let alike = 0;
  while (alike < second.length && first[alike] === second[alike]) alike++;
  return [...first, ...second.slice(alike)];
}

/**
 * `base` with what was changed in `ours` and what was changed in `theirs`.
 *
 * Where something is new in both, theirs comes first. Unless we have written
 * the line above it: whoever is in the middle of a list goes on with it.
 */
export function mergeText(
  base: string,
  ours: string,
  theirs: string,
  isOurLine: (line: string) => boolean = () => false,
): string {
  if (ours === base || ours === theirs) return theirs;
  if (theirs === base) return ours;

  const original = base.split('\n');
  const left = changes(original, theirs.split('\n')).map((change) => ({ ...change, isOurs: false }));
  const right = changes(original, ours.split('\n')).map((change) => ({ ...change, isOurs: true }));
  const inOrder = [...left, ...right].sort((a, b) => a.from - b.from || a.to - b.to);

  const merged: string[] = [];
  let line = 0;
  for (let next = inOrder.shift(); next; next = inOrder.shift()) {
    const place = { from: next.from, to: next.to, lines: [] };
    const written: { theirs: string[]; ours: string[] } = { theirs: [], ours: [] };
    for (let change: typeof next | undefined = next; change; ) {
      written[change.isOurs ? 'ours' : 'theirs'].push(...change.lines);
      place.to = Math.max(place.to, change.to);
      change = inOrder[0] && collide(place, inOrder[0]) ? inOrder.shift() : undefined;
    }
    const above = lineAbove(original, place.from);
    merged.push(
      ...original.slice(line, place.from),
      ...(above !== undefined && isOurLine(above)
        ? oneAfterTheOther(written.ours, written.theirs)
        : oneAfterTheOther(written.theirs, written.ours)),
    );
    line = place.to;
  }
  merged.push(...original.slice(line));
  return merged.join('\n');
}

/** The lines that both have: the best there is to go by when nobody knows any more what they were made from. */
export function commonText(one: string, other: string): string {
  const lines = one.split('\n');
  const common: string[] = [];
  let line = 0;
  for (const change of changes(lines, other.split('\n'))) {
    common.push(...lines.slice(line, change.from));
    line = change.to;
  }
  common.push(...lines.slice(line));
  return common.join('\n');
}

/** For what has room for one version only: whoever changed it, and we if both did. */
export function mergeValue<T>(base: T, ours: T, theirs: T): T {
  return JSON.stringify(ours) === JSON.stringify(base) ? theirs : ours;
}

/** Where a cursor belongs once `before` has become `after` around it. */
export function followPlace(before: string, after: string, position: number): number {
  const above = before.slice(0, position).split('\n');
  const line = above.length - 1;
  const lines = after.split('\n');

  let target = line;
  for (const change of changes(before.split('\n'), lines)) {
    if (change.from > line) break;
    // Its own line was replaced: the one that is at the same place now.
    if (line < change.to) {
      target += Math.min(line - change.from, Math.max(change.lines.length - 1, 0)) - (line - change.from);
      break;
    }
    target += change.lines.length - (change.to - change.from);
  }

  target = Math.min(target, lines.length - 1);
  const start = lines.slice(0, target).reduce((sum, text) => sum + text.length + 1, 0);
  const left = above[line]!;
  const right = before.split('\n')[line]!.slice(left.length);
  const now = lines[target]!;
  // If somebody has written in the same line, it stays in front of what it was in front of.
  if (left && now.endsWith(right)) return start + now.length - right.length;
  return start + Math.min(left.length, now.length);
}
