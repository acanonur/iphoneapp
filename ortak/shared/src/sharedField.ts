/**
 * A text field that several people may be writing in at once.
 *
 * What the others write is put into it as well, but not under the fingers of
 * somebody who is typing: that waits until they pause. Knows nothing about
 * React; the note editor holds one of these for each of its fields.
 */

import { mergeText } from './mergeText.js';

/** How much of a text one change must have replaced to turn it into the other. */
function difference(before: string, after: string): number {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return Math.max(before.length, after.length) - start - end;
}

export class SharedField {
  /** What has to be in the field. */
  shown: string;
  /** What was put into it by something other than typing, until more is typed. */
  replaced: { before: string; after: string } | null = null;
  /** What had been saved when the field last had nothing to add to it. */
  private agreed: string;

  constructor(
    saved: string,
    private readonly merge: (base: string, ours: string, theirs: string) => string = mergeText,
  ) {
    this.shown = saved;
    this.agreed = saved;
  }

  /** Whether there is something in the field that has not been saved. */
  get isUnsaved(): boolean {
    return this.shown !== this.agreed;
  }

  /** Somebody has typed, and the field says that this is in it now. */
  typed(text: string): void {
    const { replaced } = this;
    this.replaced = null;
    if (replaced && difference(replaced.before, text) < difference(replaced.after, text)) {
      // They were quicker than the field: it had not taken over the new text
      // yet, and now never will. What was new in it has to be put in again.
      this.shown = text;
      this.put(this.merge(replaced.before, text, replaced.after));
    } else {
      this.shown = text;
    }
  }

  /** What is saved has changed, perhaps on somebody else's phone. */
  arrived(saved: string): void {
    if (this.isUnsaved) return;
    this.agreed = saved;
    this.put(saved);
  }

  /** They have paused. Returns what is to be saved, given what is saved now. */
  settle(saved: string): string {
    const text = this.merge(this.agreed, this.shown, saved);
    this.agreed = text;
    this.put(text);
    return text;
  }

  private put(text: string): void {
    if (text === this.shown) return;
    this.replaced = { before: this.shown, after: text };
    this.shown = text;
  }
}
