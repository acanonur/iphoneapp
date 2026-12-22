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

/** What `ours` has that `theirs` does not. A line that both have added is there once. */
function onlyIn(ours: readonly string[], theirs: readonly string[]): string[] {
  const isNew = (line: string): boolean => !theirs.includes(line);
  const written = ours.filter((line) => line.trim() !== '');
  if (written.length > 0 && !written.some(isNew)) return [];
  return ours.filter((line) => line.trim() === '' || isNew(line));
}

/** `base` with what was changed in `ours` and what was changed in `theirs`. */
export function mergeText(base: string, ours: string, theirs: string): string {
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
    merged.push(...original.slice(line, place.from), ...written.theirs, ...onlyIn(written.ours, written.theirs));
    line = place.to;
  }
  merged.push(...original.slice(line));
  return merged.join('\n');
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
  return start + Math.min(above[line]!.length, lines[target]!.length);
}
