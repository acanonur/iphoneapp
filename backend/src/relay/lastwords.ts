import type { SecretaryTask, TranscriptLine } from '../types.js';
import { MarkReader } from './marks.js';
import { Declined, hasUnanswered, heardAs, note, type Speaker, type Turn } from './turns.js';

/**
 * "Never call me again" can be the last thing somebody says before they hang
 * up, or be said into the goodbye. Then nobody has answered it, and Claude is
 * asked afterwards what those words meant. If it cannot be asked — it is not
 * to be reached, or this server is being stopped — the question stays open,
 * also over a restart, and until it is settled the number is not rung.
 */

const CALL_OVER =
  'The call is over; nobody hears you any more. If they said that they do not want to be called like this again, or that they object to the use of their data, write [never]. Otherwise write [silent]. Nothing else.';

/** Asks Claude whether they do not want to be called again. */
export async function objectedIn(
  speaker: Speaker,
  turns: readonly Turn[],
  signal: AbortSignal,
): Promise<boolean> {
  const reader = new MarkReader();
  const marks = [];
  for await (const piece of speaker.answer([...turns, { role: 'user', text: note(CALL_OVER) }], signal)) {
    marks.push(...reader.push(piece).marks);
  }
  marks.push(...reader.finish().marks);
  return marks.some((mark) => mark.kind === 'never');
}

/** The conversation as it was written down, for a call whose own memory is gone. */
export function turnsFrom(lines: readonly TranscriptLine[]): Turn[] {
  return [
    { role: 'user', text: note('The call has been answered.') },
    ...lines.map((line): Turn =>
      line.role === 'other'
        ? { role: 'user', text: heardAs(line.text) }
        : { role: 'assistant', text: line.text },
    ),
  ];
}

/** When to ask again if Claude does not answer. After the last one, again and again at that distance. */
const ASK_AGAIN_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000];

export interface LastWordsOptions {
  /** Claude, for a call that is over. */
  speakerFor(task: SecretaryTask): Speaker;
  /** They do not want to be called again. */
  onObjection(task: SecretaryTask): void;
  /** Keeps the ids of the calls this is still open for, over a restart. */
  remember?(taskIds: string[]): void;
  log(message: string): void;
  /** Shortened by tests. */
  askAgainMs?: number[];
}

export class LastWords {
  private readonly open = new Map<string, SecretaryTask>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private closed = false;

  constructor(private readonly options: LastWordsOptions) {}

  /** Whether it is still open what somebody at this number said last. */
  isOpen(number: string): boolean {
    return [...this.open.values()].some((task) => task.phoneNumber === number);
  }

  /** Settles it now, or as soon as Claude can be reached. If the server is being stopped: after its next start. */
  judge(task: SecretaryTask, ask: (signal: AbortSignal) => Promise<boolean>): void {
    this.open.set(task.id, task);
    this.remember();
    if (!this.closed) void this.ask(task, ask, 0);
  }

  /** After a start: what was left open, from what was written down. */
  resume(tasks: readonly SecretaryTask[]): void {
    for (const task of tasks) {
      const turns = turnsFrom(task.lines);
      if (!hasUnanswered(turns)) continue;
      this.judge(task, (signal) => objectedIn(this.options.speakerFor(task), turns, signal));
    }
    // Calls that have been deleted meanwhile leave nothing to ask about.
    this.remember();
  }

  close(): void {
    this.closed = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private async ask(
    task: SecretaryTask,
    ask: (signal: AbortSignal) => Promise<boolean>,
    attempt: number,
  ): Promise<void> {
    let objected: boolean;
    try {
      objected = await ask(AbortSignal.timeout(20_000));
    } catch (error) {
      if (this.closed) return;
      if (!(error instanceof Declined)) {
        if (attempt === 0) {
          const reason = error instanceof Error ? error.message : String(error);
          this.options.log(`The last words of a call could not be looked at yet: ${reason.slice(0, 300)}`);
        }
        const delays = this.options.askAgainMs ?? ASK_AGAIN_MS;
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          void this.ask(task, ask, attempt + 1);
        }, delays[Math.min(attempt, delays.length - 1)]);
        timer.unref();
        this.timers.add(timer);
        return;
      }
      // Claude does not want to read it again. In doubt for whoever was called.
      objected = true;
    }
    if (this.closed) return;
    if (objected) this.options.onObjection(task);
    this.open.delete(task.id);
    this.remember();
  }

  private remember(): void {
    this.options.remember?.([...this.open.keys()]);
  }
}
