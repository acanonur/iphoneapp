/**
 * A text field that several people may be writing in at once.
 *
 * What the others write is put into it as well, but not under the fingers of
 * somebody who is typing: that waits until they pause. Knows nothing about
 * React; the note editor holds one of these for each of its fields.
 */

import { mergeText } from './mergeText.js';

/** Which part of `after` is not in `before`: where it begins, and how much is the same behind it. */
function changedPart(before: string, after: string): { start: number; rest: number } {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  let rest = 0;
  while (rest < shorter - start && before[before.length - 1 - rest] === after[after.length - 1 - rest]) rest++;
  return { start, rest };
}

/** Where the cursor is after somebody has typed. */
export function endOfTyping(before: string, after: string): number {
  return after.length - changedPart(before, after).rest;
}

/** How much one change must have taken out and put in to turn one text into the other. */
function difference(before: string, after: string): number {
  const { start, rest } = changedPart(before, after);
  return before.length + after.length - 2 * (start + rest);
}

/** Somebody can type before a new text has got into the field. It is heard of within this time. */
const CROSSING_MS = 1000;

export class SharedField {
  /** What has been in the field since somebody last typed. The last one is what has to be in it. */
  private versions: string[];
  private replacedAt = 0;
  /** What had been saved when the field last had nothing to add to it. */
  private agreed: string;

  constructor(
    saved: string,
    private readonly merge: (base: string, ours: string, theirs: string) => string = mergeText,
  ) {
    this.versions = [saved];
    this.agreed = saved;
  }

  /** What has to be in the field. */
  get shown(): string {
    return this.versions[this.versions.length - 1]!;
  }

  /** Whether there is something in the field that has not been saved. */
  get isUnsaved(): boolean {
    return this.shown !== this.agreed;
  }

  /** Somebody has typed, and the field says that this is in it now. */
  typed(text: string, now = Date.now()): void {
    const { shown } = this;
    let from = shown;
    if (now - this.replacedAt < CROSSING_MS) {
      // An iPhone also says what is in the field when only the cursor has moved.
      // This was in it before, so the new text is still on its way there.
      if (text !== shown && this.versions.includes(text)) return;
      for (const version of this.versions) {
        if (difference(version, text) < difference(from, text)) from = version;
      }
    }
    this.versions = [text];
    // The field had not taken over the new text yet, and now never will. What
    // was new in it has to be put in again.
    if (from !== shown) this.put(this.merge(from, text, shown), now);
  }

  /** What is saved has changed, perhaps on somebody else's phone. */
  arrived(saved: string, now = Date.now()): void {
    if (this.isUnsaved) return;
    this.agreed = saved;
    this.put(saved, now);
  }

  /** They have paused. Returns what is to be saved, given what is saved now. */
  settle(saved: string, now = Date.now()): string {
    const text = this.merge(this.agreed, this.shown, saved);
    this.agreed = text;
    this.put(text, now);
    return text;
  }

  private put(text: string, now: number): void {
    if (text === this.shown) return;
    this.versions = [...this.versions.slice(-4), text];
    this.replacedAt = now;
  }
}
