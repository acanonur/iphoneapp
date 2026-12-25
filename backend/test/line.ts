import { vi } from 'vitest';
import {
  Conversation,
  type ConversationEnd,
  type ConversationOptions,
  type Speaker,
  type Turn,
} from '../src/relay/conversation.js';
import type { HeardFrame, SpokenFrame } from '../src/relay/frames.js';
import { tidyLines } from '../src/transcript.js';
import type { Language, TranscriptLine } from '../src/types.js';

/**
 * A telephone line on a clock, the way the two phone companies describe
 * theirs: it speaks what it is given, at the pace of a voice, says when the
 * voice and the other side begin and end, writes down what is said, and stops
 * the voice when somebody speaks into it. For whole conversations in a moment.
 */

export const OPENINGS: Record<Language, string> = {
  de: 'Guten Tag! Hier spricht ein KI-Assistent, der im Auftrag von Ali anruft. Das Gespräch wird automatisch mitgeschrieben.',
  tr: 'İyi günler! Ben, Ali adına arayan bir yapay zekâ asistanıyım. Görüşme otomatik olarak yazıya dökülüyor.',
  en: 'Hello! This is an AI assistant calling on behalf of Ali. This call is being transcribed automatically.',
};

/** What Claude does when it is asked: answers after a while, fails, or breaks off. */
export type Scripted = string | { after?: number; text: string; breaks?: boolean } | Error;

class ScriptedClaude implements Speaker {
  readonly asked: Turn[][] = [];
  constructor(private readonly answers: Scripted[]) {}

  async *answer(turns: readonly Turn[], signal: AbortSignal): AsyncGenerator<string> {
    this.asked.push(turns.map((turn) => ({ ...turn })));
    const next = this.answers.shift() ?? '[silent]';
    if (next instanceof Error) throw next;
    const { after = 600, text, breaks = false } = typeof next === 'string' ? { text: next } : next;
    const wait = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      });
    await wait(after);
    for (let at = 0; at < text.length; at += 7) {
      yield text.slice(at, at + 7);
      await wait(5);
    }
    if (breaks) throw new Error('the connection broke');
  }

  /** What Claude was told when it was asked for the nth time (from the end: -1). */
  told(index: number): string {
    return this.asked.at(index)?.at(-1)?.text ?? '';
  }
}

interface LineOptions extends Partial<ConversationOptions> {
  language?: Language;
  /** Only finished sentences are written down, as with Turkish at Telnyx. */
  sentencesOnly?: boolean;
  /** How long after its end a sentence arrives in writing. */
  writtenAfterMs?: number;
}

const PER_CHAR_MS = 62;
const VOICE_STARTS_MS = 350;

export function telephone(answers: Scripted[], options: LineOptions = {}) {
  const { language = 'de', sentencesOnly = false, writtenAfterMs = 350, ...rest } = options;
  const claude = new ScriptedClaude(answers);
  const began = Date.now();
  const seconds = () => (Date.now() - began) / 1000;
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  /** What could be heard on the line, and when. */
  const heard: Array<{ at: number; who: 'voice' | 'other' | 'keys'; text: string }> = [];
  let shown: TranscriptLine[] = [];
  let end: (ConversationEnd & { at: number }) | null = null;

  let queue: Array<{ text: string; firm: boolean; last: boolean }> = [];
  let pending = '';
  let playing: { text: string; firm: boolean; from: number; timer: NodeJS.Timeout } | null = null;
  let speaking = false;
  let turn = '';

  const conversation = new Conversation({
    language,
    opening: OPENINGS[language],
    speaker: claude,
    maxSeconds: 600,
    sentencesOnly,
    send: take,
    onLines: (lines) => (shown = lines),
    onOver: (over) => {
      silence();
      end = { ...over, at: seconds() };
    },
    ...rest,
  });
  const hear = (frame: HeardFrame) => conversation.hear(frame);

  function take(frame: SpokenFrame): void {
    if (frame.type === 'sendDigits') heard.push({ at: seconds(), who: 'keys', text: frame.digits });
    if (frame.type !== 'text') return;
    const firm = frame.interruptible === false;
    pending += frame.token;
    for (let sentence; (sentence = /^.*?[.!?]+(\s+|$)/s.exec(pending)?.[0]); ) {
      queue.push({ text: sentence, firm, last: false });
      pending = pending.slice(sentence.length);
    }
    if (frame.last) {
      queue.push({ text: pending, firm, last: true });
      pending = '';
    }
    play(VOICE_STARTS_MS);
  }

  function play(delay: number): void {
    const next = queue[0];
    if (playing || !next) return;
    queue.shift();
    const takes = next.text.trim().length * PER_CHAR_MS;
    const { text } = next;
    const start = setTimeout(() => {
      if (!playing) return;
      if (text.trim() && !speaking) {
        speaking = true;
        hear({ type: 'speaking', who: 'voice', on: true });
      }
      if (text.trim()) heard.push({ at: seconds(), who: 'voice', text: text.trim() });
      playing.from = Date.now();
      playing.timer = setTimeout(() => {
        playing = null;
        turn += text;
        if (text.trim()) hear({ type: 'played', text: text.trim() });
        if (next.last) {
          turn = '';
          if (speaking) {
            speaking = false;
            hear({ type: 'speaking', who: 'voice', on: false });
          }
        }
        play(next.last ? VOICE_STARTS_MS : 0);
      }, takes);
    }, delay);
    playing = { text, firm: next.firm, from: Infinity, timer: start };
  }

  function silence(): void {
    if (playing) clearTimeout(playing.timer);
    playing = null;
    queue = [];
    pending = '';
  }

  /** Somebody makes a sound: the voice stops, unless it must not. */
  function soundIntoIt(): void {
    if (!speaking || playing?.firm) return;
    const part = playing ? playing.text.slice(0, Math.max(0, Math.floor((Date.now() - playing.from) / PER_CHAR_MS))) : '';
    const said = `${turn}${part}`.trim();
    silence();
    speaking = false;
    turn = '';
    hear({ type: 'interrupt', said });
    hear({ type: 'speaking', who: 'voice', on: false });
  }

  conversation.begin();
  return {
    claude,
    conversation,
    hear,
    wait,
    seconds,
    heard,
    get end() {
      return end;
    },
    /** What the user reads. */
    get shown() {
      return tidyLines(shown).map((line) => `${line.role === 'other' ? 'they' : 'we'}: ${line.text}`);
    },
    /** What the voice has said, from this second on. */
    voice: (from = 0) =>
      heard.filter((sound) => sound.who === 'voice' && sound.at >= from).map((sound) => sound.text).join(' '),
    /** They say something; it is written down while they speak, or at the end. */
    async says(text: string, { written = true } = {}): Promise<void> {
      heard.push({ at: seconds(), who: 'other', text });
      hear({ type: 'speaking', who: 'other', on: true });
      let sofar = '';
      for (const word of text.split(' ')) {
        await wait((word.length + 1) * PER_CHAR_MS);
        sofar = `${sofar} ${word}`.trim();
        soundIntoIt();
        if (!sentencesOnly) hear({ type: 'prompt', text: sofar, last: false });
      }
      hear({ type: 'speaking', who: 'other', on: false });
      if (!written) return;
      await wait(writtenAfterMs);
      hear({ type: 'prompt', text, last: true });
    },
    /** The words of an interruption arrive before the report about it. */
    async saysFasterThanReported(text: string): Promise<void> {
      hear({ type: 'prompt', text, last: true });
      await wait(20);
      soundIntoIt();
    },
    /** A cough, music, a television. */
    async noise(ms: number): Promise<void> {
      hear({ type: 'speaking', who: 'other', on: true });
      soundIntoIt();
      await wait(ms);
      hear({ type: 'speaking', who: 'other', on: false });
    },
    /** Waits for the voice to begin, and then for it to finish. */
    async voiceTurn(atMostMs = 30_000): Promise<void> {
      const started = Date.now();
      while (!playing && queue.length === 0 && !end && Date.now() - started < atMostMs) await wait(50);
      while ((playing || queue.length > 0) && !end) await wait(50);
      await wait(50);
    },
    async untilOver(atMostMs = 700_000): Promise<number> {
      const started = Date.now();
      while (!end && Date.now() - started < atMostMs) await wait(100);
      return end?.at ?? Infinity;
    },
  };
}
