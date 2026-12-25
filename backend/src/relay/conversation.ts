import type { Language, TranscriptLine } from '../types.js';
import type { HeardFrame, SpokenFrame } from './frames.js';
import { MarkReader, type Mark } from './marks.js';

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
  /** After the goodbye: how long the other side has for theirs. */
  goodbyeMs: number;
  /** How often the words that are being spoken right now are passed on. */
  liveEveryMs: number;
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
  goodbyeMs: 1_400,
  liveEveryMs: 400,
  perCharMs: 75,
  voiceStartMs: 1_200,
};

/** How often nobody may answer before the secretary gives up ... */
const SILENCES = 2;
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

/** What somebody says who has not finished, although the goodbye has been said. */
const NOT_FINISHED =
  /\?|\b(moment|momentchen|warten|warte|halt|stopp|stop|wait|hold on|one more|noch etwas|noch was|noch eine|bekleyin|bekle|dakika|saniye|durun|bir şey daha)\b/i;

const CALL_OVER =
  'The call is over; nobody hears you any more. If they said that they do not want to be called like this again, write [never]. Otherwise write [silent]. Nothing else.';

/** A full stop after one of these does not end a sentence. */
const SHORTENED = /(?:^|[\s(„“"])(?:dr|prof|hr|fr|st|nr|mr|mrs|ms|sn|av|doç|uzm|op|\p{L}|\d+)$/iu;
/** Said on parting, whatever comes after it. */
const FAREWELL =
  /wiederhör|wiederseh|tschüs|schöne[nrs]? |goodbye|\bbye\b|(nice|good|lovely) (day|evening|weekend)|iyi (günler|akşamlar)|hoşça|görüşmek/i;

/** Where the goodbye itself begins: at the last sentence, or a farewell before it. */
function goodbyeAt(words: string): number {
  const starts = [0];
  for (const end of words.matchAll(/[.!?…]+[“”"»]*\s+(?=\S)/g)) {
    if (!SHORTENED.test(words.slice(0, end.index))) starts.push(end.index + end[0].length);
  }
  let at = starts.pop()!;
  while (starts.length > 0 && FAREWELL.test(words.slice(starts.at(-1), at))) at = starts.pop()!;
  return at;
}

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
  /** The voice is still busy with what came before it. */
  queued: boolean;
  since: number;
}

type Timer =
  | 'greeting'
  | 'firstLook'
  | 'grace'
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
  log?: (message: string) => void;
  timings?: Partial<Timings>;
}

function note(words: string): string {
  return `<line>${words}</line>`;
}

/** What somebody said must not look like one of our own marks. */
function heardAs(words: string): string {
  return `<heard>${tidy(words.replace(/[<>]/g, ' '))}</heard>`;
}

function tidy(words: string): string {
  return words.replace(/\s+/g, ' ').trim();
}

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
  private onHold = false;
  private silences = 0;
  private failures = 0;
  private answers = 0;
  private closing: EndReason = 'done';
  private objected = false;
  /** Something was said over the goodbye that deserves an answer. */
  private goOn = false;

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
    this.after('greeting', this.timings.greetingMs, () => this.open());
    const { maxSeconds } = this.options;
    if (maxSeconds >= 2 * LAST_MINUTE_S) {
      this.after('lastMinute', (maxSeconds - LAST_MINUTE_S) * 1000, () => this.lastMinute());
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
   * goodbye — Claude is asked what those meant.
   */
  async objectedAtLast(signal: AbortSignal): Promise<boolean> {
    if (this.objected) return true;
    if (this.news.length > 0) {
      this.turns.push({ role: 'user', text: this.news.join('\n') });
      this.news = [];
    }
    const last = this.turns.at(-1);
    if (last?.role !== 'user' || !last.text.includes('<heard>')) return false;
    this.turns.push({ role: 'user', text: note(CALL_OVER) });
    const reader = new MarkReader();
    let marks: Mark[] = [];
    for await (const piece of this.options.speaker.answer([...this.turns], signal)) {
      marks = marks.concat(reader.push(piece).marks);
    }
    return marks.concat(reader.finish().marks).some((mark) => mark.kind === 'never');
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
        else if (frame.on) this.otherStarts(5_000);
        else this.otherPauses();
        break;
      case 'played':
        if (this.speech && !this.speech.over) this.speech.played += ` ${frame.text}`;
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
    this.otherStarts(2_500);
    this.show();
  }

  /** `forMs`: how long to believe it if nothing more is heard of it. */
  private otherStarts(forMs: number): void {
    // Their hello has begun: it may take its time, counted from its beginning.
    if (this.phase === 'greeting' && !this.otherTalks) {
      this.after('greeting', this.timings.greetingAtMostMs, () => this.open());
    }
    this.otherTalks = true;
    this.after('talking', forMs, () => this.otherPauses());
    this.cancel('silence');
    if (this.phase === 'closing' && this.speech?.over !== false) {
      // They say something to the goodbye: hear them out.
      this.after('goodbye', this.timings.goodbyeMs * 3, () => this.over());
    }
  }

  private otherPauses(): void {
    this.otherTalks = false;
    this.cancel('talking');
    if (this.phase === 'greeting') {
      // A click on the line, or a hello that is still being written down.
      this.after('greeting', this.timings.greetingMs, () => this.open());
    } else if (this.reply && !this.reply.said) {
      // What they said is still being written down; it may change the answer.
      this.reply.notBefore = Math.max(this.reply.notBefore, Date.now() + this.timings.graceMs);
      this.deliver(this.reply);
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
    this.onHold = false;
    this.lines.push({ role: 'other', text: words });
    this.news.push(heardAs(words));
    this.show(true);

    if (this.phase === 'greeting') {
      this.open();
    } else if (this.phase === 'closing') {
      const farewell = words.split(' ').length <= 8 && !NOT_FINISHED.test(words);
      if (!farewell) this.goOn = true;
      if (this.speech?.over !== false) this.afterGoodbye(farewell);
    } else {
      this.respond();
    }
  }

  // MARK: - Deciding what to say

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
        reply.raw += piece;
        this.take(reply, reply.reader.push(piece));
        if (this.reply !== reply) return;
        if (reply.raw.length > LONGEST_ANSWER) break;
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

  private has(reply: Reply, ...kinds: Array<Mark['kind']>): boolean {
    return reply.marks.some((mark) => kinds.includes(mark.kind));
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
      if (this.otherTalks) return;
      const wait = reply.notBefore - Date.now();
      if (wait > 0) {
        this.after('grace', wait, () => this.deliver(reply));
        return;
      }
      if (this.has(reply, 'opening')) this.undisclosed = true;
    }
    const last = reply.complete;
    const firm = this.has(reply, 'end', 'never');
    let words = reply.unsaid;
    let kept = '';
    // Whoever does not want to be called again has objected already.
    if (this.owesNotice() && this.has(reply, 'end') && !this.has(reply, 'never')) {
      if (last) {
        words = this.withNotice(words);
      } else {
        // Which sentence is the last one shows only when nothing follows it.
        const goodbye = this.goodbyeIn(words);
        [words, kept] = [words.slice(0, goodbye), words.slice(goodbye)];
      }
    }
    if (words.trim() || (last && this.speech?.open)) {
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

  /** Where the goodbye begins in what is still to be said. A sentence that has begun is finished first. */
  private goodbyeIn(words: string): number {
    const said = this.speech?.open ? this.speech.line.text.slice(this.speech.opening).trim() : '';
    let from = 0;
    if (said && !/[.!?…][“”"»]*$/.test(said)) {
      const end = /[.!?…]+[“”"»]*(?=\s|$)/.exec(words);
      from = end ? end.index + end[0].length : words.length;
    }
    return from + goodbyeAt(words.slice(from));
  }

  /** The last words of the call, with the notice before the goodbye. */
  private withNotice(words: string): string {
    if (!this.owesNotice()) return words;
    this.noticed = true;
    const notice = this.options.notice!;
    this.news.push(note(`Before the goodbye, the voice added: "${notice}"`));
    const at = this.goodbyeIn(words);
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
    this.turns.push({ role: 'assistant', text: reply.raw.trim() });
    const keys = reply.marks.find((mark) => mark.kind === 'keys');
    if (keys) this.options.send({ type: 'sendDigits', digits: keys.keys });
    if (this.has(reply, 'wait')) this.onHold = true;
    if (this.has(reply, 'never')) this.objected = true;
    if (this.has(reply, 'end', 'never')) {
      this.closing = 'done';
      this.phase = 'closing';
      this.goOn = false;
      if (this.speech?.over !== false) this.afterGoodbye(false);
      return;
    }
    if (this.speech?.over !== false) {
      if (this.news.length > 0) this.respond();
      else this.listen();
    }
  }

  private failed(reply: Reply, error: unknown): void {
    this.reply = null;
    const reason = error instanceof Error ? error.message : String(error);
    this.options.log?.(`Claude did not answer on a call: ${reason.slice(0, 300)}`);
    if (reply.said) {
      // Half a sentence is out. It ends here, and the other side has the word.
      this.turns.push({ role: 'assistant', text: reply.raw.trim() });
      if (this.speech?.open) this.say(reply.unsaid, { last: true });
      return;
    }
    this.failures += 1;
    if (error instanceof Declined || this.failures > 1) {
      this.leave(FIXED[this.options.language].trouble, 'technical');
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
      const busyFor = speech && !speech.over ? Math.max(0, this.remaining(speech)) : 0;
      speech = {
        line: { role: 'assistant', text: '' },
        open: true,
        over: false,
        firm: false,
        opening: 0,
        played: '',
        queued: speech !== null && !speech.over,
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
      speech.queued = false;
      this.expectEnd(speech);
    } else if (speech.queued) {
      // The end of what came before it.
      speech.queued = false;
    } else {
      // A breath between two sentences is not the end.
      this.after('voice', Math.min(250, this.timings.goodbyeMs), () => this.voiceDone(speech));
    }
  }

  private voiceDone(speech: Speech): void {
    if (this.speech !== speech || speech.over || speech.open) return;
    speech.over = true;
    this.cancel('voice');
    if (this.phase === 'closing') this.afterGoodbye(false);
    else if (this.reply) return;
    else if (this.news.length > 0) this.respond();
    else this.listen();
  }

  /** They spoke into the middle of it. What was not said any more was not said. */
  private interrupted(said: string | null): void {
    const speech = this.speech;
    if (!speech || speech.over) return;
    const whole = tidy(speech.line.text);
    const heard = whole.slice(0, heardUpTo(whole, tidy(speech.played), tidy(said ?? ''))).trim();
    speech.open = false;
    speech.over = true;
    this.cancel('voice');
    if (!heard) this.lines = this.lines.filter((line) => line !== speech.line);
    else if (heard.length < whole.length) speech.line.text = `${heard} …`;

    // Who is calling has to be heard to the end; otherwise it is said again.
    if (speech.opening > 0 && heard.length < speech.opening - 2) this.undisclosed = true;
    const notice = tidy(this.options.notice ?? '');
    if (notice && whole.includes(notice) && !heard.includes(notice)) this.noticed = false;

    const reply = this.reply;
    this.reply = null;
    reply?.stop.abort();
    this.cancel('slow');
    this.cancel('giveUp');
    const words = heard.slice(speech.opening).trim();
    const turn = { role: 'assistant' as const, text: words ? `${words} …` : '[silent]' };
    if (!reply && this.turns.at(-1)?.role === 'assistant') this.turns[this.turns.length - 1] = turn;
    else if (reply) this.turns.push(turn);
    this.news.push(note('The other side spoke and you stopped there. The rest was not heard.'));
    if (this.phase === 'closing' && this.closing === 'done') this.phase = 'talking';
    this.show(true);
    // Their words follow in a moment. Should they not, the silence is noticed.
    this.listen();
  }

  // MARK: - Silence

  private listen(): void {
    if (this.phase !== 'talking' || this.reply || this.otherTalks) return;
    if (this.speech && !this.speech.over) return;
    this.after('silence', this.onHold ? this.timings.onHoldMs : this.timings.silenceMs, () =>
      this.nobodySpeaks(),
    );
  }

  private nobodySpeaks(): void {
    this.silences += 1;
    if (this.silences > (this.onHold ? MINUTES_ON_HOLD : SILENCES)) {
      this.leave(FIXED[this.options.language].nobody, 'silence');
      return;
    }
    const seconds = Math.round((this.onHold ? this.timings.onHoldMs : this.timings.silenceMs) / 1000);
    this.news.push(
      note(
        this.onHold
          ? `You are still waiting. Nobody has said anything for ${seconds} seconds. Go on waiting with [silent], or ask briefly whether somebody is there.`
          : `Nobody has said anything for ${seconds} seconds.`,
      ),
    );
    this.respond();
  }

  // MARK: - The end

  private lastMinute(): void {
    if (this.phase !== 'talking') return;
    this.news.push(note('One minute is left, then the line is cut. Come to the end now: confirm what was agreed and say goodbye.'));
    if (!this.reply && !this.otherTalks && this.speech?.over !== false) this.respond();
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
    this.phase = 'closing';
    this.closing = reason;
    this.goOn = false;
    // Silence: there is nobody to tell.
    const owed = reason !== 'silence' && this.owesNotice();
    this.say(owed ? this.withNotice(words) : this.gap() + words, { last: true, firm: true });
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
    this.after('goodbye', theyDid ? this.timings.goodbyeMs / 4 : this.timings.goodbyeMs, () => this.over());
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
