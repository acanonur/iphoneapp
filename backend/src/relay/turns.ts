/** What Claude is told about a call, and what it answers: the conversation from its side. */

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

/** Decides what is said next. The text arrives piece by piece, with marks (see marks.ts). */
export interface Speaker {
  answer(turns: readonly Turn[], signal: AbortSignal): AsyncIterable<string>;
}

/** Claude does not want to go on with this conversation. Asking again would not help. */
export class Declined extends Error {}

export function tidy(words: string): string {
  return words.replace(/\s+/g, ' ').trim();
}

/** Something about the line that nobody said aloud. */
export function note(words: string): string {
  return `<line>${words}</line>`;
}

/** What somebody said must not look like one of our own marks. */
export function heardAs(words: string): string {
  return `<heard>${tidy(words.replace(/[<>]/g, ' '))}</heard>`;
}

/** Whether the other side has said something since it was last answered. */
export function hasUnanswered(turns: readonly Turn[]): boolean {
  const answered = turns.map((turn) => turn.role).lastIndexOf('assistant');
  return turns.slice(answered + 1).some((turn) => turn.text.includes('<heard>'));
}
