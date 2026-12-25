import type { Language, TranscriptLine } from '../types.js';
import type { HeardFrame, SpokenFrame } from './frames.js';
import { goodbyeAt, isFarewell, sentenceEnd, wholeSentences } from './goodbyes.js';
import { objectedIn } from './lastwords.js';
import { MarkReader, type Mark } from './marks.js';
import { Declined, hasUnanswered, heardAs, note, tidy, type Speaker, type Turn } from './turns.js';

export { Declined, type Speaker, type Turn } from './turns.js';

/**
 * One live phone call, from the moment somebody picks up to the last word.
 *
 * The phone company sends what the other side says, as text, and speaks what
 * it is sent (see frames.ts). Claude decides what to say (see speaker.ts).
 * What is in between is here: when to speak and when to be quiet, what
 * happens when somebody is interrupted, silence, waiting, goodbyes — and the
 * one sentence that is not left to anybody: that an AI is calling, and for
 * whom. Nobody hears another word before that one.
 */

export type EndReason =
  | 'done' // everything has been said
  | 'mailbox' // a machine answered
  | 'silence' // nobody there, or not any more
  | 'time' // the time limit
  | 'technical'; // no answer from Claude

export interface ConversationEnd {
  reason: EndReason;
  /** The person does not want to be called like this again. */
  objected: boolean;
}

export interface Timings {
  /** How long the other side has to say hello before the secretary speaks first ... */
  greetingMs: number;
  /** ... and how long their hello may take. */
  greetingAtMostMs: number;
  /** After their hello: how long to wait for Claude to tell a person from a machine. */
  firstLookMs: number;
  /** Where only finished sentences arrive: how long to wait whether another one follows. */
  graceMs: number;
  /** Claude is silent for so long: say that it takes a moment ... */
  slowMs: number;
  /** ... and after this long, stop waiting for that answer and ask again. */
  giveUpMs: number;
  /** Claude could not be reached: how long before trying again. */
  againMs: number;
  /** Nobody speaks: how long until the secretary asks whether anyone is there ... */
  silenceMs: number;
  /** ... and after having been asked to wait. */
  onHoldMs: number;
  /** The voice was cut off, or a noise has ended: how long to wait for the words that belong to it. */
  wordsMs: number;
  /** An answer is ready, and there are sounds, but no words: how long to wait for some. */
  soundsMs: number;
  /** Nobody speaks, but there are sounds: how long somebody may be looking something up. */
  busyMs: number;
  /** After the goodbye: how long the other side has for theirs. */
  goodbyeMs: number;
  /** How often the words that are being spoken right now are passed on. */
  liveEveryMs: number;
  /** How long somebody may speak before their words arrive, where only finished sentences do. */
  sentenceMs: number;
  /** How long one character takes to say, where the line does not say when the voice is done. */
  perCharMs: number;
  /** Added to that: the time until the voice begins. */
  voiceStartMs: number;
}

const TIMINGS: Timings = {
  greetingMs: 1_800,
  greetingAtMostMs: 10_000,
  firstLookMs: 1_300,
  graceMs: 600,
  slowMs: 3_500,
  giveUpMs: 8_000,
  againMs: 800,
  silenceMs: 11_000,
  onHoldMs: 60_000,
  wordsMs: 2_500,
  soundsMs: 4_000,
  busyMs: 120_000,
  goodbyeMs: 1_400,
  liveEveryMs: 400,
  sentenceMs: 15_000,
  perCharMs: 75,
  voiceStartMs: 1_200,
};

/** How often nobody may answer before the secretary gives up ... */
const SILENCES = 2;
/** ... how many more times after a key was pressed: it may be ringing at somebody's desk ... */
const RINGING = 5;
/** ... and how many minutes it waits when it was asked to. */
const MINUTES_ON_HOLD = 5;
/** So many answers no conversation needs. It stops a loop of two machines, and its bill. */
const MOST_ANSWERS = 150;
/** ... and nobody on the phone listens to more than this in one go (in characters). */
const LONGEST_ANSWER = 1_200;
/** Before the time limit: when Claude is told, and when the goodbye is said in any case. */
const LAST_MINUTE_S = 60;
const LAST_WORDS_S = 14;

const FIXED: Record<Language, Record<'moment' | 'trouble' | 'time' | 'nobody' | 'goodbye', string>> = {
  de: {
    goodbye: 'Auf Wiederhören!',
    moment: 'Einen kleinen Moment bitte.',
    trouble:
      'Es tut mir leid, ich habe gerade ein technisches Problem und muss das Gespräch leider beenden. Auf Wiederhören!',
    time: 'Leider muss ich das Gespräch jetzt beenden. Vielen Dank für Ihre Zeit. Auf Wiederhören!',
    nobody: 'Ich kann Sie leider nicht hören und lege jetzt auf. Auf Wiederhören!',
  },
  tr: {
    goodbye: 'İyi günler!',
    moment: 'Bir saniye lütfen.',
    trouble:
      'Özür dilerim, şu anda teknik bir sorun yaşıyorum ve görüşmeyi sonlandırmam gerekiyor. İyi günler!',
    time: 'Maalesef görüşmeyi şimdi sonlandırmam gerekiyor. Zaman ayırdığınız için teşekkür ederim. İyi günler!',
    nobody: 'Maalesef sizi duyamıyorum, şimdi kapatıyorum. İyi günler!',
  },
  en: {
    goodbye: 'Goodbye!',
    moment: 'One moment, please.',
    trouble: 'I am sorry, I am having a technical problem and have to end this call. Goodbye!',
    time: 'I am afraid I have to end this call now. Thank you for your time. Goodbye!',
    nobody: 'I am afraid I cannot hear you, so I will hang up now. Goodbye!',
  },
};

const LAST_MINUTE =
  'One minute is left, then the line is cut. Come to the end now: confirm what was agreed and say goodbye.';
const BROKEN_OFF =
  'Your last sentence broke off in the middle. Finish it, without beginning again.';

/** One answer of Claude's, while it is being written and said. */
interface Reply {
  stop: AbortController;
  reader: MarkReader;
  /** Everything Claude wrote, marks included. */
  raw: string;
  marks: Mark[];
  /** Words that have not been passed on to the voice yet. */
  unsaid: string;
  /** Whether any of it has been. */
  said: boolean;
  complete: boolean;
  /** Not to be said before this moment: the other side may be going on. */
  notBefore: number;
  /** "One moment, please" has been said for it. */
  excused: boolean;
  /** Since when it has been waiting for the other side to be quiet. */
  heldSince: number | null;
}

/** What the voice says in one go, until the other side has its turn again. */
interface Speech {
  line: TranscriptLine;
  /** More is to come. */
  open: boolean;
  /** It has been said to the end, or cut off. */
  over: boolean;
  /** Cannot be interrupted. */
  firm: boolean;
  /** How much of the beginning is the opening sentence. */
  opening: number;
  /** What the line says has been played. */
  played: string;
  /** What the voice is still busy with. Until that is over, nothing of this one is heard. */
  behind: Speech | null;
  since: number;
}

type Timer =
  | 'greeting'
  | 'firstLook'
  | 'grace'
  | 'held'
  | 'slow'
  | 'giveUp'
  | 'silence'
  | 'talking'
  | 'voice'
  | 'goodbye'
  | 'live'
  | 'lastMinute'
  | 'lastWords';

export interface ConversationOptions {
  language: Language;
  /** That an AI is calling, for whom, and what becomes of the words. Said first, word for word. */
  opening: string;
  /**
   * What they have to be told before the call is over, about their rights. Said
   * once, right before the goodbye, to whoever has said a word.
   */
  notice?: string | null;
  speaker: Speaker;
  /** The whole call may take so long. */
  maxSeconds: number;
  /** The phone company sends whole sentences only, not the words as they come. */
  sentencesOnly?: boolean;
  send(frame: SpokenFrame): void;
  /** The conversation so far, each time it has changed. */
  onLines(lines: TranscriptLine[]): void;
  /** Called once, when nothing more will be said: hang up. */
  onOver(end: ConversationEnd): void;
  /** Called once, as soon as they have said that they do not want to be called again. */
  onObjection?(): void;
  log?: (message: string) => void;
  timings?: Partial<Timings>;
}

/** Something is said in it: a lone full stop after a mark is no word. */
const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/**
 * How much of a text had been spoken when somebody spoke into it. `played` is
 * what the line reported as finished; `last` the words it was at — of the
 * whole text, or only of the piece it was busy with.
 */
function heardUpTo(whole: string, played: string, last: string): number {
  const finished = whole.startsWith(played) ? played.length : 0;
  if (!last) return finished;
  let at = whole.indexOf(last, finished);
  if (at === -1) at = whole.indexOf(last);
  // Not found word for word (a number read out differently, say): by its length.
  return Math.max(finished, at === -1 ? Math.min(last.length, whole.length) : at + last.length);
}

export class Conversation {
  private phase: 'ringing' | 'greeting' | 'talking' | 'closing' | 'over' = 'ringing';
  private readonly timings: Timings;
  private readonly timers = new Map<Timer, NodeJS.Timeout>();

  /** What Claude knows of the conversation. */
  private readonly turns: Turn[] = [];
  /** What has been said or noticed since Claude was last asked. */
  private news: string[] = [];
  /** What the user reads. */
  private lines: TranscriptLine[] = [];
  /** The words the other side is saying right now. */
  private hearing = '';

  private reply: Reply | null = null;
  private speech: Speech | null = null;
  /** The opening has to come before the next word that is said. */
  private undisclosed = true;
  /** The notice has been given. */
  private noticed = false;

  private otherTalks = false;
  private linesTellWhoTalks = false;
  /** Until when their hello may take, once it has begun. */
  private greetingUntil: number | null = null;
  private onHold = false;
  /** A key was pressed, and nobody has been spoken to since. */
  private putThrough = false;
  private silences = 0;
  /** There have been sounds since the last silence was noticed. */
  private sounds = false;
  /** When the other side last said a word. */
  private lastHeard = 0;
  /** Since when nobody has said a word. A noise is none. */
  private quietSince = 0;
  /** The voice was cut off, and nobody has said yet by what. */
  private cutOff = false;
  /** The last minute has begun, and Claude does not know yet. */
  private hurry = false;
  private failures = 0;
  private answers = 0;
  private closing: EndReason = 'done';
  private objected = false;
  /** Something was said over the goodbye that deserves an answer. */
  private goOn = false;
  /** The goodbye has been said, and nothing after it but answers to such words. */
  private parting = false;
  /** The goodbye of this program's own, where it was not Claude's. */
  private ownGoodbye = '';

  constructor(private readonly options: ConversationOptions) {
    this.timings = { ...TIMINGS, ...options.timings };
  }

  get isOver(): boolean {
    return this.phase === 'over';
  }

  /** The conversation as it stands. */
  transcript(): TranscriptLine[] {
    const lines = this.lines.map((line) => ({ ...line }));
    if (this.hearing) lines.push({ role: 'other', text: this.hearing });
    return lines;
  }

  /** Somebody has picked up. Whoever is called says something first, as a rule. */
  begin(): void {
    if (this.phase !== 'ringing') return;
    this.phase = 'greeting';
    this.lastHeard = this.quietSince = Date.now();
    this.after('greeting', this.timings.greetingMs, () => this.open());
    const { maxSeconds } = this.options;
    if (maxSeconds >= 2 * LAST_MINUTE_S) {
      // Told along with the next thing there is to answer: a question that has
      // just been asked may still be answered first.
      this.after('lastMinute', (maxSeconds - LAST_MINUTE_S) * 1000, () => (this.hurry = true));
    }
    const lastWordsS = LAST_WORDS_S + ((this.options.notice?.length ?? 0) * this.timings.perCharMs) / 1000;
    this.after('lastWords', Math.max(1, maxSeconds - lastWordsS) * 1000, () =>
      this.leave(FIXED[this.options.language].time, 'time'),
    );
  }

  /** The line is gone, or the user hung up. Nothing more is said, and nobody is told. */
  stop(): void {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.reply?.stop.abort();
    this.reply = null;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    // The voice stopped in the middle of it: what came after was never heard.
    for (let { speech } = this; speech && !speech.over; speech = speech.behind) {
      this.cutTo(speech, this.saidOf(speech));
    }
    // The words that were just being spoken count as said.
    if (this.hearing) {
      this.lines.push({ role: 'other', text: this.hearing });
      this.news.push(heardAs(this.hearing));
      this.hearing = '';
    }
    this.options.onLines(this.transcript());
  }

  /**
   * After the end: whether they do not want to be called again. If nobody
   * answered their last words — they hung up on them, or spoke them into the
   * goodbye — Claude is asked what those meant. May be asked again if it fails.
   */
  async objectedAtLast(signal: AbortSignal): Promise<boolean> {
    if (this.objected) return true;
    if (!this.hasLastWords) return false;
    return objectedIn(this.options.speaker, this.allTurns(), signal);
  }

  /** Whether the other side said something last that nobody has answered. */
  get hasLastWords(): boolean {
    return hasUnanswered(this.allTurns());
  }

  /** They do not want to be called like this again: that is certain already. */
  get hasObjected(): boolean {
    return this.objected;
  }

  private allTurns(): Turn[] {
    if (this.news.length === 0) return [...this.turns];
    return [...this.turns, { role: 'user', text: this.news.join('\n') }];
  }

  hear(frame: HeardFrame): void {
    if (this.phase === 'ringing' || this.phase === 'over') return;
    switch (frame.type) {
      case 'prompt':
        if (frame.last) this.heard(tidy(frame.text));
        else this.hears(tidy(frame.text));
        break;
      case 'interrupt':
        this.interrupted(frame.said);
        break;
      case 'speaking':
        this.linesTellWhoTalks = true;
        if (frame.who === 'voice') this.voiceSpeaks(frame.on);
        else if (frame.on) this.otherStarts(this.timings.sentenceMs);
        else this.otherPauses();
        break;
      case 'played':
        if (this.speech && !this.speech.over) {
          (this.speech.behind ?? this.speech).played += ` ${frame.text}`;
        }
        break;
      case 'error':
        this.options.log?.(`The relay reports: ${frame.description.slice(0, 200)}`);
        break;
      default:
        break;
    }
  }

  // MARK: - The other side

  /** They are in the middle of a sentence. */
  private hears(words: string): void {
    if (!words) return;
    this.hearing = words;
    this.quietSince = Date.now();
    this.otherStarts(2_500);
    this.show();
  }

  /** `forMs`: how long to believe it if nothing more is heard of it. */
  private otherStarts(forMs: number): void {
    if (this.phase === 'greeting' && !this.otherTalks) {
      // Their hello has begun. It may take its time, counted from its
      // beginning: a radio at the other end begins again and again.
      this.greetingUntil ??= Date.now() + this.timings.greetingAtMostMs;
      this.openIn(this.timings.greetingAtMostMs);
    }
    this.otherTalks = true;
    this.sounds = true;
    this.after('talking', forMs, () => this.otherPauses());
    this.listen();
    if (this.phase === 'closing' && this.speech?.over !== false) {
      // They say something to the goodbye: hear them out.
      this.hangUpIn(Math.max(forMs, this.timings.goodbyeMs * 3));
    }
  }

  private otherPauses(): void {
    this.otherTalks = false;
    this.cancel('talking');
    if (this.phase === 'greeting') {
      // A click on the line, or a hello that is still being written down.
      this.openIn(this.timings.greetingMs);
    } else if (this.reply && !this.reply.said) {
      // What they said is still being written down; it may change the answer.
      const { reply } = this;
      const wait = Math.min(Date.now() + this.timings.graceMs, this.heldUntil(reply));
      reply.notBefore = Math.max(reply.notBefore, wait);
      this.deliver(reply);
    } else if (this.phase === 'closing') {
      // Their words to the goodbye arrive in a moment.
      if (this.speech?.over !== false) this.hangUpIn(this.timings.goodbyeMs * 2);
    } else {
      this.listen();
    }
  }

  /** They have finished a sentence, or their turn. */
  private heard(words: string): void {
    this.hearing = '';
    this.otherTalks = false;
    this.cancel('talking');
    if (!words) {
      this.show(true);
      if (this.reply) this.deliver(this.reply);
      else this.listen();
      return;
    }
    this.silences = 0;
    this.sounds = false;
    this.lastHeard = this.quietSince = Date.now();
    this.cutOff = false;
    this.lines.push({ role: 'other', text: words });
    this.news.push(heardAs(words));
    this.show(true);

    if (this.phase === 'greeting') {
      this.open();
    } else if (this.phase === 'closing') {
      // "I cannot hear you": then every word says that there is somebody.
      const farewell = this.closing !== 'silence' && isFarewell(words);
      if (!farewell) this.goOn = true;
      if (this.speech?.over !== false) this.afterGoodbye(farewell);
    } else {
      this.respond();
    }
  }

  // MARK: - Deciding what to say

  private openIn(ms: number): void {
    const left = this.greetingUntil === null ? ms : this.greetingUntil - Date.now();
    this.after('greeting', Math.min(ms, left), () => this.open());
  }

  /** Their hello is over, or there was none: time to say who is calling. */
  private open(): void {
    if (this.phase !== 'greeting') return;
    this.cancel('greeting');
    this.phase = 'talking';
    const greeted = this.news.length > 0 || this.hearing !== '';
    this.news.unshift(
      note(greeted ? 'The call has been answered.' : 'The call has been answered. Nobody has said anything yet.'),
    );
    if (this.hearing) this.news.push(note('They are still speaking. So far:'), heardAs(this.hearing));
    this.respond();
    if (greeted) {
      // Perhaps it is a mailbox or a menu, and Claude is about to say so.
      this.after('firstLook', this.timings.firstLookMs, () => this.disclose());
    } else {
      // A silent line: whoever is there is waiting for a voice.
      this.disclose();
    }
  }

  /** Says the opening now, if it is still to be said and nobody is talking. */
  private disclose(): void {
    if (this.phase !== 'talking' || !this.undisclosed || this.otherTalks) return;
    if (this.reply?.said || this.reply?.marks.length) return;
    if (this.speech && !this.speech.over) return;
    this.say('', { last: false });
  }

  /** Asks Claude, with everything that has been heard since the last time. */
  private respond(): void {
    if (this.phase !== 'talking') return;
    if (this.reply) {
      // It is being said already: what was heard is answered after it.
      if (this.reply.said) return;
      this.reply.stop.abort();
      this.reply = null;
      this.cancel('slow');
      this.cancel('giveUp');
    }
    if (this.speech && !this.speech.open && !this.speech.over) return;
    if (this.news.length === 0 && this.turns.at(-1)?.role !== 'user') return;
    if (this.hurry) {
      this.hurry = false;
      this.news.push(note(LAST_MINUTE));
    }

    this.answers += 1;
    if (this.answers > MOST_ANSWERS) {
      this.leave(FIXED[this.options.language].time, 'time');
      return;
    }
    this.cancel('silence');
    if (this.news.length > 0) {
      this.turns.push({ role: 'user', text: this.news.join('\n') });
      this.news = [];
    }
    this.ask(this.options.sentencesOnly ? this.timings.graceMs : 0);
  }

  /** `waitMs`: how long to keep the answer back. `afterMs`: when to ask at all. */
  private ask(waitMs: number, afterMs = 0): Reply {
    const reply: Reply = {
      stop: new AbortController(),
      reader: new MarkReader(),
      raw: '',
      marks: [],
      unsaid: '',
      said: false,
      complete: false,
      notBefore: Date.now() + waitMs,
      excused: false,
      heldSince: null,
    };
    this.reply = reply;
    void this.read(reply, afterMs);
    return reply;
  }

  private async read(reply: Reply, afterMs: number): Promise<void> {
    if (afterMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, afterMs).unref());
      if (this.reply !== reply) return;
    }
    const watch = () => {
      this.after('slow', this.timings.slowMs, () => this.excuse(reply));
      this.after('giveUp', this.timings.giveUpMs, () => {
        if (this.reply !== reply) return;
        reply.stop.abort();
        this.failed(reply, new Error(`no answer for ${this.timings.giveUpMs} ms`));
      });
    };
    const unwatch = () => {
      this.cancel('slow');
      this.cancel('giveUp');
    };
    watch();
    try {
      for await (const piece of this.options.speaker.answer([...this.turns], reply.stop.signal)) {
        if (this.reply !== reply) return;
        watch();
        // Too long: the sentence is finished, and that was it.
        const end = reply.raw.length + piece.length > LONGEST_ANSWER ? sentenceEnd(piece) : -1;
        const taken = end === -1 ? piece : piece.slice(0, end);
        reply.raw += taken;
        this.take(reply, reply.reader.push(taken));
        if (this.reply !== reply) return;
        if (end !== -1 || reply.raw.length > 2 * LONGEST_ANSWER) break;
      }
      if (this.reply !== reply) return;
      if (!reply.raw.trim()) throw new Error('an empty answer');
      unwatch();
      reply.complete = true;
      this.failures = 0;
      this.take(reply, reply.reader.finish());
    } catch (error) {
      // Not needed any more, and stopped for that reason.
      if (this.reply !== reply) return;
      unwatch();
      this.failed(reply, error);
    }
  }

  /** The answer takes its time: a word in between, so that nobody thinks the line is dead. */
  private excuse(reply: Reply): void {
    if (this.reply !== reply || this.phase !== 'talking') return;
    if (reply.said || reply.excused || reply.marks.length > 0) return;
    // Nobody notices the pause while there is still something to be heard.
    if (this.otherTalks || this.stillTalking()) return;
    if (this.undisclosed) {
      // There is something better to say.
      this.say('', { last: false });
      return;
    }
    reply.excused = true;
    this.say(`${FIXED[this.options.language].moment} `, { last: false });
  }

  private take(reply: Reply, { marks, words }: { marks: Mark[]; words: string }): void {
    reply.marks.push(...marks);
    reply.unsaid += words;
    this.deliver(reply);
  }

  /** They have been told goodbye, and what came after it was no new beginning. */
  private get goodbyeSaid(): boolean {
    return this.parting && this.closing === 'done';
  }

  private has(reply: Reply, ...kinds: Array<Mark['kind']>): boolean {
    return reply.marks.some((mark) => kinds.includes(mark.kind));
  }

  /** Until when an answer waits for words, while there are only sounds. */
  private heldUntil(reply: Reply): number {
    if (reply.heldSince === null) return Infinity;
    // Where only whole sentences arrive, the sound is all there is of them for a while.
    const { sentenceMs, soundsMs } = this.timings;
    return reply.heldSince + (this.options.sentencesOnly ? sentenceMs : soundsMs);
  }

  /**
   * While they are speaking, an answer waits. A sound may be the beginning of
   * a sentence — or a radio, and nobody hears a word if that is waited for.
   */
  private mustWait(reply: Reply): boolean {
    if (!this.otherTalks) return false;
    reply.heldSince ??= Date.now();
    const inTheMiddle = this.hearing !== '' && Date.now() - this.quietSince < this.timings.wordsMs;
    const left = this.heldUntil(reply) - Date.now();
    if (!inTheMiddle && left <= 0) return false;
    this.after('held', Math.max(left, this.timings.graceMs), () => this.deliver(reply));
    return true;
  }

  /** Passes on what may be said by now. */
  private deliver(reply: Reply): void {
    if (this.reply !== reply || this.phase !== 'talking') return;
    if (!reply.said) {
      // A machine does not mind being hung up on while it is talking.
      if (this.has(reply, 'mailbox')) {
        this.closing = 'mailbox';
        this.over();
        return;
      }
      if (this.mustWait(reply)) return;
      const wait = reply.notBefore - Date.now();
      if (wait > 0) {
        this.after('grace', wait, () => this.deliver(reply));
        return;
      }
      // Not twice in a row, where it has just been said while Claude was thinking.
      const justSaid = this.speech?.open === true && this.speech.opening > 0;
      if (this.has(reply, 'opening') && !justSaid) this.undisclosed = true;
    }
    const last = reply.complete;
    const firm = this.has(reply, 'end', 'never');
    let words = reply.unsaid;
    // Nobody is hung up on without a word — unless the goodbye has been said.
    if (last && firm && !reply.said && !hasWords(words) && !this.goodbyeSaid) {
      words = FIXED[this.options.language].goodbye;
    }
    let kept = '';
    // Whoever does not want to be called again has objected already.
    if (this.owesNotice() && this.has(reply, 'end') && !this.has(reply, 'never')) {
      if (last) {
        words = this.withNotice(words);
      } else {
        // Which sentence is the last one shows only when nothing follows it.
        const goodbye = goodbyeAt(words, this.beingSaid());
        [words, kept] = [words.slice(0, goodbye), words.slice(goodbye)];
      }
    }
    if (hasWords(words) || (last && this.speech?.open)) {
      reply.unsaid = kept;
      reply.said = true;
      this.say(words, { last, firm });
    }
    if (last) this.finished(reply);
  }

  /** Nobody has told them about their rights yet, and there is somebody to tell. */
  private owesNotice(): boolean {
    return Boolean(this.options.notice) && !this.noticed && this.lines.some((line) => line.role === 'other');
  }

  /** What the voice is in the middle of, without the opening. */
  private beingSaid(): string {
    return this.speech?.open ? this.speech.line.text.slice(this.speech.opening).trim() : '';
  }

  /** The last words of the call, with the notice before the goodbye. */
  private withNotice(words: string): string {
    if (!this.owesNotice()) return this.gap() + words;
    this.noticed = true;
    const notice = this.options.notice!;
    this.news.push(note(`Before the goodbye, the voice added: "${notice}"`));
    const at = goodbyeAt(words, this.beingSaid());
    const before = words.slice(0, at).trim();
    const goodbye = words.slice(at).trim() || FIXED[this.options.language].goodbye;
    return `${this.gap()}${before ? `${before} ` : ''}${notice} ${goodbye}`;
  }

  /** The space between what is being said and what comes after it. */
  private gap(): string {
    return this.speech?.open && !/\s$/.test(this.speech.line.text) ? ' ' : '';
  }

  /** Everything Claude wrote has been passed on. */
  private finished(reply: Reply): void {
    this.reply = null;
    // It has been decided: a machine is not told who is calling.
    this.cancel('firstLook');
    const answersThem = hasUnanswered(this.turns);
    this.turns.push({ role: 'assistant', text: reply.raw.trim() });
    const keys = reply.marks.find((mark) => mark.kind === 'keys');
    if (keys) {
      this.options.send({ type: 'sendDigits', digits: keys.keys });
      // Whatever has been said was said to a machine. Whoever comes on the
      // line now does not know yet who is calling.
      this.undisclosed = true;
      this.putThrough = true;
    } else if (reply.said && answersThem) {
      this.putThrough = false;
    }
    // Neither an announcement nor asking whether anybody is there ends the waiting.
    this.onHold =
      this.has(reply, 'wait') || (this.onHold && (this.has(reply, 'silent') || !answersThem));
    if (this.has(reply, 'never')) this.objects();
    // Nothing to say to what they said to the goodbye: then that was all.
    const nothingMore = this.goodbyeSaid && !reply.said && this.has(reply, 'silent');
    if (this.has(reply, 'end', 'never') || nothingMore) {
      this.close('done');
      if (this.speech?.over !== false) this.afterGoodbye(nothingMore || !reply.said);
      return;
    }
    if (reply.said || this.onHold) this.parting = false;
    if (this.speech?.over !== false) {
      if (this.news.length > 0) this.respond();
      else this.listen();
    }
  }

  /** Kept at once: whatever happens to the call or to this server, that has been said. */
  private objects(): void {
    if (this.objected) return;
    this.objected = true;
    this.options.onObjection?.();
  }

  private failed(reply: Reply, error: unknown): void {
    this.reply = null;
    const reason = error instanceof Error ? error.message : String(error);
    this.options.log?.(`Claude did not answer on a call: ${reason.slice(0, 300)}`);
    this.failures += 1;
    const never = this.has(reply, 'never');
    if (never) this.objects();
    if (reply.said) {
      // The last word may be half of one, and was not passed on.
      this.turns.push({ role: 'assistant', text: reply.raw.replace(/\S+$/, '').trim() || '[silent]' });
    }
    if (never || (reply.said && this.has(reply, 'end'))) {
      // What there was to say has been said, or most of it. Goodbye.
      const words = `${wholeSentences(reply.unsaid)} ${FIXED[this.options.language].goodbye}`.trim();
      this.close('done');
      this.say(never ? this.gap() + words : this.withNotice(words), { last: true, firm: true });
      return;
    }
    if (error instanceof Declined || this.failures > 1) {
      this.leave(FIXED[this.options.language].trouble, 'technical');
      return;
    }
    if (reply.said) {
      // Half a sentence is out: Claude finishes it as soon as the voice is there.
      this.news.push(note(BROKEN_OFF));
      if (this.speech?.open) this.say(reply.unsaid, { last: true });
      else if (this.speech?.over !== false) this.respond();
      return;
    }
    const again = this.ask(0, this.timings.againMs);
    if (reply.excused) again.excused = true;
    else this.excuse(again);
  }

  // MARK: - The voice

  /** Hands words to the voice. Before the first ones, the opening is said. */
  private say(words: string, { last, firm = false }: { last: boolean; firm?: boolean }): void {
    let speech = this.speech;
    if (!speech || !speech.open) {
      const behind = speech && !speech.over ? speech : null;
      const busyFor = behind ? Math.max(0, this.remaining(behind)) : 0;
      speech = {
        line: { role: 'assistant', text: '' },
        open: true,
        over: false,
        firm: false,
        opening: 0,
        played: '',
        behind,
        since: Date.now() + busyFor,
      };
      this.speech = speech;
      this.lines.push(speech.line);
    }
    if (this.undisclosed) {
      this.undisclosed = false;
      const opening = `${this.options.opening} `;
      speech.line.text += opening;
      speech.opening = speech.line.text.length;
      speech.firm = true;
      this.options.send({ type: 'text', token: opening, last: false, interruptible: false });
    }
    if (words || last) {
      speech.line.text += words;
      speech.firm = firm;
      this.options.send({
        type: 'text',
        token: words,
        last,
        ...(firm ? { interruptible: false as const } : {}),
      });
    }
    if (last) {
      speech.open = false;
      this.expectEnd(speech);
    }
    this.show(true);
  }

  /** How long the voice needs for what it has been given, counted from now. */
  private remaining(speech: Speech): number {
    const takes = this.timings.voiceStartMs + speech.line.text.length * this.timings.perCharMs;
    return speech.since + takes - Date.now();
  }

  private stillTalking(): boolean {
    return this.speech !== null && !this.speech.over && this.remaining(this.speech) > 0;
  }

  /** The line says when the voice is done. Should it not, this does. */
  private expectEnd(speech: Speech): void {
    const spare = this.linesTellWhoTalks ? speech.line.text.length * this.timings.perCharMs : 0;
    this.after('voice', Math.max(0, this.remaining(speech)) + spare, () => this.voiceDone(speech));
  }

  private voiceSpeaks(on: boolean): void {
    const speech = this.speech;
    if (!speech || speech.over || speech.open) return;
    if (on) {
      speech.behind = null;
      this.expectEnd(speech);
    } else if (speech.behind) {
      // The end of what came before it.
      speech.behind = null;
    } else {
      // A breath between two sentences is not the end.
      this.after('voice', Math.min(250, this.timings.goodbyeMs), () => this.voiceDone(speech));
    }
  }

  private voiceDone(speech: Speech): void {
    if (this.speech !== speech || speech.over || speech.open) return;
    speech.over = true;
    this.quietSince = Date.now();
    this.cancel('voice');
    if (this.phase === 'closing') this.afterGoodbye(false);
    else if (this.reply) return;
    else if (this.news.length > 0) this.respond();
    else this.listen();
  }

  /** How much of it has been spoken by now: as the line reports it, or else by the clock. */
  private saidOf(speech: Speech): string {
    const whole = tidy(speech.line.text);
    // The line reports a sentence when it is over; the clock knows of the one after it.
    const reported = heardUpTo(whole, tidy(speech.played), '');
    const spokenFor = Date.now() - speech.since - this.timings.voiceStartMs;
    const length = Math.floor(spokenFor / this.timings.perCharMs);
    if (length >= whole.length) return whole;
    return whole.slice(0, Math.max(reported, length <= 0 ? 0 : whole.lastIndexOf(' ', length) + 1)).trim();
  }

  /** What was not said any more was not said. */
  private cutTo(speech: Speech, heard: string): void {
    speech.open = false;
    speech.over = true;
    this.cancel('voice');
    if (!heard) this.lines = this.lines.filter((line) => line !== speech.line);
    else if (heard.length < tidy(speech.line.text).length) speech.line.text = `${heard} …`;
  }

  /** They spoke into the middle of it. */
  private interrupted(said: string | null): void {
    if (!this.speech || this.speech.over) return;
    const { behind } = this.speech;
    // One that is still waiting for its turn is dropped together with the one before it.
    const dropped = behind ? this.speech : null;
    const speech = behind ?? this.speech;
    const whole = tidy(speech.line.text);
    const heard = whole.slice(0, heardUpTo(whole, tidy(speech.played), tidy(said ?? ''))).trim();
    const lost = `${whole.slice(heard.length)} ${tidy(dropped?.line.text ?? '')}`;
    this.cutTo(speech, heard);
    if (dropped) this.cutTo(dropped, '');

    // Who is calling has to be heard to the end; otherwise it is said again.
    if ((speech.opening > 0 && heard.length < speech.opening - 2) || dropped?.opening) this.undisclosed = true;
    // So has the notice: whatever of it was lost, it was not heard.
    const notice = tidy(this.options.notice ?? '');
    if (notice && !heard.includes(notice) && lost.includes(notice.slice(-10))) this.noticed = false;

    const reply = this.reply;
    this.reply = null;
    // That much was clear already, even if the apology was not heard.
    if (reply && this.has(reply, 'never')) this.objects();
    reply?.stop.abort();
    this.cancel('slow');
    this.cancel('giveUp');
    const words = heard.slice(speech.opening).trim();
    const turn = { role: 'assistant' as const, text: words ? `${words} …` : '[silent]' };
    if (!reply && this.turns.at(-1)?.role === 'assistant') this.turns[this.turns.length - 1] = turn;
    else if (reply) this.turns.push(turn);
    this.quietSince = Date.now();
    const theirWords = this.news.some((entry) => entry.startsWith('<heard>'));
    this.news.push(note('The other side spoke and you stopped there. The rest was not heard.'));
    if (this.phase === 'closing' && this.closing === 'done' && !this.objected) {
      this.phase = 'talking';
      this.parting = false;
    }
    this.show(true);
    if (this.phase === 'closing') {
      const goodbye = this.ownGoodbye;
      this.ownGoodbye = '';
      if (goodbye && lost.includes(goodbye.slice(-10))) {
        // It waited behind the sentence that was cut off: once more. Not at
        // once, for the line still has to report that the voice has stopped.
        this.after('voice', this.timings.goodbyeMs / 2, () => this.sayGoodbye(goodbye));
      } else {
        this.afterGoodbye(false);
      }
      return;
    }
    // Their words may have been faster than the report about them.
    if (theirWords) {
      this.respond();
      return;
    }
    // They follow in a moment. Should they not, it was a cough.
    this.cutOff = true;
    this.listen();
  }

  // MARK: - Silence

  /**
   * Waits for words. How long is counted from the last ones, not from the last
   * noise. That may be the beginning of a sentence, and then its words are
   * waited for — but a television next to the receiver is nobody who answers.
   */
  private listen(): void {
    if (this.phase !== 'talking' || this.reply) return;
    if (this.speech && !this.speech.over) return;
    const { wordsMs, onHoldMs, silenceMs, sentenceMs } = this.timings;
    const limit = this.cutOff ? wordsMs : this.onHold ? onHoldMs : silenceMs;
    const left = limit - (Date.now() - this.quietSince);
    const atMost = left + sentenceMs;
    const wait = this.otherTalks ? atMost : Math.max(left, Math.min(limit, wordsMs));
    this.after('silence', Math.min(wait, atMost), () => this.nobodySpeaks());
  }

  private nobodySpeaks(): void {
    this.quietSince = Date.now();
    if (this.cutOff) {
      // Nothing came of it: Claude takes up its sentence again.
      this.cutOff = false;
      this.respond();
      return;
    }
    const busy = this.sounds && !this.onHold && Date.now() - this.lastHeard < this.timings.busyMs;
    this.sounds = this.otherTalks;
    if (!busy) this.silences += 1;
    const most = this.onHold ? MINUTES_ON_HOLD : SILENCES + (this.putThrough ? RINGING : 0);
    if (this.silences > most) {
      this.leave(FIXED[this.options.language].nobody, 'silence');
      return;
    }
    const seconds = Math.round((this.onHold ? this.timings.onHoldMs : this.timings.silenceMs) / 1000);
    const quiet = `Nobody has said anything for ${seconds} seconds.`;
    let words = quiet;
    if (this.onHold) {
      words = `You are still waiting. ${quiet} Go on waiting with [silent], or ask briefly whether somebody is there.`;
    } else if (this.putThrough) {
      words = `${quiet} It may be ringing where the key has put you through to: go on waiting with [silent].`;
    } else if (busy) {
      words = `${quiet} But there are sounds. If they are looking something up, leave them the time with [silent].`;
    }
    this.news.push(note(words));
    this.respond();
  }

  // MARK: - The end

  /** From here on, only what they say to the goodbye can change anything. */
  private close(reason: EndReason): void {
    this.phase = 'closing';
    this.closing = reason;
    this.goOn = false;
    this.parting = true;
  }

  /**
   * Says a sentence of its own, not Claude's, and hangs up. Whoever has not
   * heard yet who is calling is told that first: a call that just breaks off
   * leaves people wondering who it was.
   */
  private leave(words: string, reason: EndReason): void {
    // A goodbye that is under way ends by itself.
    if (this.phase === 'over' || this.phase === 'closing') return;
    this.reply?.stop.abort();
    this.reply = null;
    this.cancel('slow');
    this.cancel('giveUp');
    this.cancel('firstLook');
    this.cancel('grace');
    this.cancel('silence');
    this.cancel('greeting');
    this.close(reason);
    this.ownGoodbye = words;
    this.sayGoodbye(words);
  }

  private sayGoodbye(words: string): void {
    this.cancel('goodbye');
    // Silence: there is nobody to tell about their rights.
    const all = this.closing === 'silence' ? this.gap() + words : this.withNotice(words);
    this.say(all, { last: true, firm: true });
  }

  /** The goodbye has been said: a moment for theirs, or for what they still want. */
  private afterGoodbye(theyDid: boolean): void {
    if (this.phase !== 'closing') return;
    const mayGoOn = this.closing === 'done' || this.closing === 'silence';
    if (this.goOn && mayGoOn && !this.objected) {
      this.goOn = false;
      this.phase = 'talking';
      this.cancel('goodbye');
      this.respond();
      return;
    }
    // They may have begun to say something: then they are heard out.
    if (this.otherTalks) this.hangUpIn(this.timings.sentenceMs);
    else this.hangUpIn(theyDid ? this.timings.goodbyeMs / 4 : this.timings.goodbyeMs);
  }

  /** `ms`: how long to listen until then. A noise that does not become words is not waited for without end. */
  private hangUpIn(ms: number): void {
    const atMost = this.quietSince + this.timings.sentenceMs - Date.now();
    this.after('goodbye', Math.min(ms, atMost), () => this.over());
  }

  private over(): void {
    if (this.phase === 'over') return;
    const end = { reason: this.closing, objected: this.objected };
    this.stop();
    this.options.onOver(end);
  }

  // MARK: - Small things

  private after(name: Timer, ms: number, action: () => void): void {
    this.cancel(name);
    const timer = setTimeout(() => {
      this.timers.delete(name);
      if (this.phase !== 'over') action();
    }, Math.max(0, ms));
    timer.unref();
    this.timers.set(name, timer);
  }

  private cancel(name: Timer): void {
    const timer = this.timers.get(name);
    if (timer) clearTimeout(timer);
    this.timers.delete(name);
  }

  /** Passes the conversation on: at once when something was finished, else now and then. */
  private show(now = false): void {
    if (now) {
      this.cancel('live');
      this.options.onLines(this.transcript());
      return;
    }
    if (this.timers.has('live')) return;
    this.after('live', this.timings.liveEveryMs, () => this.options.onLines(this.transcript()));
  }
}
