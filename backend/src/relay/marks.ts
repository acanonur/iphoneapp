/**
 * Claude writes what the voice is to say, and now and then a mark in square
 * brackets for what cannot be said: that the call is over, that a key has to
 * be pressed. This takes the two apart while the text is still arriving, and
 * keeps out what a voice would read aloud badly.
 */

export type Mark =
  | { kind: 'wait' } // the other side asked for patience
  | { kind: 'silent' } // nothing to say now
  | { kind: 'opening' } // somebody new is on the line: say again who is calling
  | { kind: 'end' } // the rest is the goodbye
  | { kind: 'never' } // ... and this number is not to be called again
  | { kind: 'mailbox' } // a machine: hang up without a word
  | { kind: 'keys'; keys: string };

/** A bracket that is still open after this many characters is no mark. */
const LONGEST_MARK = 40;

function markFrom(inside: string): Mark | null {
  const words = inside.trim().toLowerCase();
  switch (words) {
    case 'wait':
    case 'silent':
    case 'opening':
    case 'end':
    case 'never':
    case 'mailbox':
      return { kind: words };
    default: {
      const keys = /^(?:keys?|press)[:\s]\s*([0-9*#][0-9*#\s,-]*)$/.exec(words)?.[1]?.replace(/[\s,-]/g, '');
      return keys && keys.length <= 20 ? { kind: 'keys', keys } : null;
    }
  }
}

export interface Spoken {
  marks: Mark[];
  /** Words that can be said now. Never ends in the middle of a word. */
  words: string;
}

export class MarkReader {
  private rest = '';
  /** A space has been passed on last, or nothing at all: no other one is needed. */
  private spaced = true;

  /** Takes the next piece of the text and says what has become clear by it. */
  push(piece: string): Spoken {
    this.rest += piece;
    return this.take(false);
  }

  /** The text is complete: whatever was held back comes out. */
  finish(): Spoken {
    return this.take(true);
  }

  private take(complete: boolean): Spoken {
    const marks: Mark[] = [];
    let words = '';
    for (;;) {
      const open = this.rest.search(/[[<]/);
      if (open === -1) break;
      const close = this.rest.indexOf(this.rest[open] === '[' ? ']' : '>', open);
      if (close === -1) {
        // Perhaps a mark that has not arrived completely.
        if (!complete && this.rest.length - open <= LONGEST_MARK) {
          words += this.rest.slice(0, open);
          this.rest = this.rest.slice(open);
          return { marks, words: this.clean(words) };
        }
        // A bracket that is never closed is not said; what follows it is.
        words += `${this.rest.slice(0, open)} `;
        this.rest = this.rest.slice(open + 1);
        continue;
      }
      const mark =
        this.rest[open] === '[' ? markFrom(this.rest.slice(open + 1, close)) : null;
      if (mark) marks.push(mark);
      words += `${this.rest.slice(0, open)} `;
      this.rest = this.rest.slice(close + 1);
    }
    if (complete) {
      words += this.rest;
      this.rest = '';
    } else {
      // The last word may go on in the next piece.
      const lastSpace = this.rest.search(/\s\S*$/);
      if (lastSpace !== -1) {
        words += this.rest.slice(0, lastSpace + 1);
        this.rest = this.rest.slice(lastSpace + 1);
      }
    }
    return { marks, words: this.clean(words) };
  }

  /** No list signs, asterisks or line breaks, and no space too many. */
  private clean(words: string): string {
    let plain = words.replace(/[*_`~|\\{}]|^#+\s|^[-–•]\s/gm, '').replace(/\s+/g, ' ');
    if (this.spaced) plain = plain.trimStart();
    if (plain) this.spaced = plain.endsWith(' ');
    return plain;
  }
}
