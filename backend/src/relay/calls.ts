import { randomBytes } from 'node:crypto';
import type { ClaudeSettings } from '../claude.js';
import { clockAt } from '../clock.js';
import { disclosureLine, liveRules, liveTask, rightsLine } from '../prompt.js';
import type { CallErrorCode, CallProvider, SecretaryTask, StartCallResult } from '../types.js';
import {
  Conversation,
  type ConversationEnd,
  type Speaker,
  type Timings,
} from './conversation.js';
import { readFrame, type SpokenFrame } from './frames.js';
import { LastWords } from './lastwords.js';
import type { LineEnding, LineEvent, PhoneLine } from './line.js';
import { ClaudeSpeaker } from './speaker.js';

/**
 * Calls whose conversation runs through this server. The phone company rings
 * the number; when somebody picks up, it opens a connection to an address
 * that was made up for this one call, and the conversation takes place there
 * (see conversation.ts). What the two companies this works with do
 * differently is in providers/telnyx.ts and providers/twilio.ts.
 */

/** The connection to the phone company, as far as it matters here. */
export interface RelaySocket {
  send(text: string): void;
  close(): void;
}

/** What the connection is to do with what comes in. */
export interface RelayEar {
  message(raw: string): void;
  closed(): void;
}

/** How long a phone rings. A mailbox often picks up after 20 to 25 seconds. */
const RING_SECONDS = 45;
/** Nobody has answered, and nobody has said so: end the call from here. */
const RING_AT_MOST_MS = (RING_SECONDS + 20) * 1000;
/** Answered: the connection has to be there by then. */
const CONNECT_AT_MOST_MS = 15_000;
/** The line is down: how long to wait for the company to say why. */
const REASON_AT_MOST_MS = 4_000;
/** A connection that ends this soon after the company reported an error on it broke. */
const BROKEN_WITHIN_MS = 3_000;
/** After its end, a call is still known for a while: late messages are no surprise. */
const REMEMBERED_MS = 10 * 60_000;
/** When to try again to end a call. It must not go on at the owner's cost. */
const HANG_UP_DELAYS_MS = [0, 1_000, 3_000, 8_000, 20_000];

/** Whoever is called is asked to have picked up for a reason: these are none. */
const NOBODY: CallErrorCode[] = ['no_answer', 'busy', 'declined', 'voicemail'];

interface LiveCall {
  task: SecretaryTask;
  token: string;
  callId: string | null;
  /** Settles once the phone company has said whether it places the call. */
  placing: Promise<unknown>;
  answeredAt: number | null;
  conversation: Conversation | null;
  socket: RelaySocket | null;
  /** When the company last reported an error on the connection. */
  troubleAt: number | null;
  /** The connection is gone, and nobody had said goodbye. */
  cutOff: boolean;
  /** The user has hung up, perhaps before there was a call. */
  cancelled: boolean;
  /** Their last words have been looked at, or are being looked at. */
  heardOut: boolean;
  /** The task has been closed; nothing about it changes any more. */
  closed: boolean;
  timer: NodeJS.Timeout | null;
}

export type TaskUpdate = (
  taskId: string,
  patch: Partial<SecretaryTask>,
  options?: { lineOpenSeconds?: number; ownRecord?: boolean },
) => void;

export interface RelayCallsOptions {
  line: PhoneLine;
  claude: ClaudeSettings;
  /** Where this server can be reached: https://… */
  baseUrl: () => string | null;
  eventsUrl: () => string | null;
  maxCallMinutes: number;
  update: TaskUpdate;
  /** Somebody does not want to be called like this again. */
  onObjection?: (task: SecretaryTask) => void;
  /** Keeps the ids of the calls whose last words are still to be looked at, over a restart. */
  rememberLastWords?: (taskIds: string[]) => void;
  /** Where whoever was called can read about the service, if there is such a page. */
  about?: () => string | null;
  log: (message: string) => void;
  /** Tells the owner of the server what only they can put right. */
  advise?: (message: string) => void;
  now?: () => Date;
  /** Shortened by tests. */
  timings?: Partial<Timings>;
  hangUpDelaysMs?: number[];
  askAgainMs?: number[];
  reasonAtMostMs?: number;
}

/** The path under which the phone company opens its connection. */
export const RELAY_PATH = '/relay/';

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class RelayCalls implements CallProvider {
  readonly simulated = false;

  private readonly byToken = new Map<string, LiveCall>();
  private readonly byTask = new Map<string, LiveCall>();
  private readonly byCallId = new Map<string, LiveCall>();
  private readonly lastWords: LastWords;
  private stopping = false;

  constructor(private readonly options: RelayCallsOptions) {
    this.lastWords = new LastWords({
      speakerFor: (task) => this.speakerFor(task),
      onObjection: (task) => this.options.onObjection?.(task),
      remember: (taskIds) => this.options.rememberLastWords?.(taskIds),
      log: options.log,
      ...(options.askAgainMs ? { askAgainMs: options.askAgainMs } : {}),
    });
  }

  get name(): string {
    return this.options.line.name;
  }

  // MARK: - Starting and stopping

  async startCall(task: SecretaryTask): Promise<StartCallResult> {
    const base = this.options.baseUrl();
    const eventsUrl = this.options.eventsUrl();
    if (!base || !eventsUrl) {
      throw new Error('This server has no public address, so the phone company cannot reach it');
    }
    if (!task.phoneNumber) throw new Error('There is no number to call');
    if (this.stopping) throw new Error('This server is being stopped');

    const call: LiveCall = {
      task,
      // Whoever knows it can take part in the call: nobody can guess it.
      token: randomBytes(32).toString('base64url'),
      callId: null,
      placing: Promise.resolve(),
      answeredAt: null,
      conversation: null,
      socket: null,
      troubleAt: null,
      cutOff: false,
      cancelled: false,
      heardOut: false,
      closed: false,
      timer: null,
    };
    this.byToken.set(call.token, call);
    this.byTask.set(task.id, call);

    const dialling = this.options.line.dial({
      taskId: task.id,
      to: task.phoneNumber,
      language: task.language,
      relayUrl: `${base.replace(/^http/, 'ws')}${RELAY_PATH}${call.token}`,
      eventsUrl,
      ringSeconds: RING_SECONDS,
      maxSeconds: this.options.maxCallMinutes * 60,
    });
    call.placing = dialling.catch(() => null);
    let callId: string;
    try {
      callId = await dialling;
    } catch (error) {
      // An event may have named it meanwhile: then there is a call after all.
      if (!call.callId) this.forget(call);
      throw error;
    }
    this.know(call, callId);
    return { providerCallId: callId };
  }

  /**
   * The user hangs up. What was said up to now is kept; the engine closes the
   * task. A phone company that does not answer is asked again: for the user,
   * the call is over now.
   */
  async stopCall(task: SecretaryTask): Promise<void> {
    const call = this.byTask.get(task.id);
    if (!call) {
      // From before a restart. There is no conversation, but maybe a call.
      if (task.providerCallId) await this.options.line.hangUp(task.providerCallId);
      return;
    }
    call.cancelled = true;
    // Still being placed: whoever places it comes back here with its id.
    if (!call.callId) return;
    this.shut(call);
    void this.hangUp(call.callId);
    this.hearOut(call);
  }

  /** Ends a call this server lost its hold of, in a restart. */
  abandon(callId: string): void {
    void this.hangUp(callId);
  }

  /** After a start: calls that ended with words nobody has answered. */
  resume(tasks: readonly SecretaryTask[]): void {
    this.lastWords.resume(tasks);
  }

  /** Whether somebody at this number may just have said that they do not want to be called again. */
  isAsking(number: string): boolean {
    return this.lastWords.isOpen(number);
  }

  /** The server is being stopped: nobody is left on the line with nobody. */
  async shutDown(): Promise<void> {
    this.stopping = true;
    const running = [...this.byTask.values()].filter((call) => !call.closed);
    // Nobody can be asked any more what they meant by their last words. That
    // is done after the next start.
    this.lastWords.close();
    const ended = running.map(async (call) => {
      this.close(call, 'technical', 'The server was stopped during the call');
      this.hearOut(call);
      // Still being placed: it can be ended as soon as it has a name.
      if (!call.callId) await call.placing;
      if (call.callId) await this.options.line.hangUp(call.callId).catch(() => {});
    });
    await Promise.race([
      Promise.all(ended),
      new Promise((resolve) => setTimeout(resolve, 3_000).unref()),
    ]);
    for (const call of [...this.byTask.values()]) this.forget(call);
  }

  // MARK: - What the phone company reports

  /** Whether there is a call with this id, or for this task. */
  knows(callId: string): boolean {
    return this.byCallId.has(callId);
  }

  /** `taskId`: as sent along with the call, for a report that is faster than the answer to it. */
  event(callId: string | null, taskId: string | null, event: LineEvent): void {
    const call =
      (callId ? this.byCallId.get(callId) : undefined) ?? (taskId ? this.byTask.get(taskId) : undefined);
    if (!call) {
      // The company placed a call although the request for it seemed to have
      // failed, or this server has been started anew since. Nobody here will
      // say a word on it, so nobody is to stand there listening to nothing.
      if (callId && event.type !== 'over') {
        this.options.log(`A call was ${event.type} that nobody here is holding; ended`);
        void this.hangUp(callId);
      }
      return;
    }
    if (callId && !call.callId) this.know(call, callId);
    // One request, one call. A second one with the same task is not this one's.
    if (callId && call.callId !== callId) {
      this.options.log(`A second call for the same request (${callId}); ended`);
      if (event.type !== 'over') void this.hangUp(callId);
      return;
    }
    if (call.closed) return;
    if (event.type === 'over') this.lineIsDown(call, event.ending);
    else if (event.type === 'answered') this.answered(call);
    // Hung up by the user before it had a name: it has one now.
    else if (call.cancelled && call.callId) void this.hangUp(call.callId);
  }

  private answered(call: LiveCall): void {
    if (call.closed || call.answeredAt) return;
    call.answeredAt = Date.now();
    if (call.cancelled) return;
    this.options.update(call.task.id, { status: 'in_progress' });
    if (!call.conversation) {
      this.watch(call, CONNECT_AT_MOST_MS, () => {
        this.options.log('A call was answered, but the phone company opened no connection to it');
        if (call.callId) void this.hangUp(call.callId);
        this.close(call, 'technical', 'The conversation could not be started');
      });
    }
  }

  private lineIsDown(call: LiveCall, ending: LineEnding): void {
    if (call.conversation) {
      this.hearOut(call);
      // Ended from here because the connection was gone: nobody has hung up.
      const broke = ending.errorCode === 'technical' || this.broke(call) || (call.cutOff && ending.fromHere);
      this.close(call, broke ? 'technical' : null, ending.detail);
      return;
    }
    const picked = call.answeredAt !== null && ending.errorCode === null;
    if (picked) {
      // They picked up, and the company did not start the conversation. It
      // tells nobody but the owner's account why, and that is easily missed.
      this.options.advise?.(
        `Somebody picked up, but the phone company did not start the conversation (${ending.detail}). ` +
          'If this happens every time: VOICE_DE, VOICE_TR or VOICE_EN may name a voice the company does not know, ' +
          'or its additional terms for AI have not been accepted in the account there.',
      );
    }
    this.close(call, picked ? 'technical' : (ending.errorCode ?? 'no_answer'), ending.detail);
  }

  /** The connection did not end, it failed: the company had just reported an error on it. */
  private broke(call: LiveCall): boolean {
    return call.cutOff && call.troubleAt !== null;
  }

  /** It has rung for longer than it should have, and no report has come about it. */
  private neverAnswered(call: LiveCall): void {
    if (call.closed || call.answeredAt || !call.callId) return;
    void this.hangUp(call.callId);
    this.close(call, 'no_answer', 'Nobody answered');
  }

  // MARK: - The conversation

  /**
   * The phone company opens its connection. Null if there is no such call, or
   * none that is still waiting for one.
   */
  connect(token: string, socket: RelaySocket): RelayEar | null {
    const call = this.byToken.get(token);
    if (!call || call.closed || call.cancelled || call.socket) return null;
    call.socket = socket;
    return {
      message: (raw) => this.message(call, socket, raw),
      closed: () => this.disconnected(call, socket),
    };
  }

  private message(call: LiveCall, socket: RelaySocket, raw: string): void {
    if (call.closed || call.socket !== socket) return;
    const frame = readFrame(raw);
    if (!frame) return;
    if (frame.type !== 'setup') {
      if (frame.type === 'error') call.troubleAt = Date.now();
      call.conversation?.hear(frame);
      return;
    }
    if (call.conversation) return;
    if (frame.callId) {
      if (!call.callId) this.know(call, frame.callId);
      if (call.callId !== frame.callId) {
        this.options.log('A connection named another call than the one it was opened for; refused');
        call.socket = null;
        socket.close();
        return;
      }
    }
    this.answered(call);
    this.talk(call, socket);
  }

  private speakerFor(task: SecretaryTask): Speaker {
    return new ClaudeSpeaker(
      this.options.claude,
      liveRules(task.language),
      liveTask(task, {
        opening: disclosureLine(task.language, task.userName, 'written'),
        clock: clockAt(task.phoneNumber, this.options.now?.() ?? new Date()),
        about: this.options.about?.() ?? null,
      }),
    );
  }

  private talk(call: LiveCall, socket: RelaySocket): void {
    const { task } = call;
    const about = this.options.about?.() ?? null;
    const maxSeconds = this.options.maxCallMinutes * 60;
    call.conversation = new Conversation({
      language: task.language,
      opening: disclosureLine(task.language, task.userName, 'written'),
      notice: about ? rightsLine(task.language, about) : null,
      speaker: this.speakerFor(task),
      maxSeconds,
      sentencesOnly: this.options.line.sentencesOnly(task.language),
      send: (frame) => this.send(socket, frame),
      onLines: (lines) => {
        if (!call.closed) this.options.update(task.id, { lines }, { ownRecord: true });
      },
      onOver: (end) => this.saidGoodbye(call, end),
      onObjection: () => this.options.onObjection?.(task),
      log: this.options.log,
      ...(this.options.timings ? { timings: this.options.timings } : {}),
    });
    // The company cuts the line at the limit. Should it not, this does.
    this.watch(call, (maxSeconds + 20) * 1000, () => {
      if (call.callId) void this.hangUp(call.callId);
      this.close(call, null, 'The time limit was reached');
    });
    call.conversation.begin();
  }

  private send(socket: RelaySocket, frame: SpokenFrame): void {
    try {
      socket.send(JSON.stringify(frame));
    } catch (error) {
      this.options.log(`Could not speak on a call: ${reasonOf(error)}`);
    }
  }

  /** The conversation has come to its end: hang up. */
  private saidGoodbye(call: LiveCall, end: ConversationEnd): void {
    if (call.closed) return;
    if (end.reason !== 'mailbox') this.hearOut(call);
    if (call.socket) this.send(call.socket, { type: 'end' });
    if (call.callId) void this.hangUp(call.callId);
    switch (end.reason) {
      case 'mailbox':
        this.close(call, 'voicemail', 'A mailbox answered');
        break;
      case 'technical':
        this.close(call, 'technical', 'Claude did not answer during the call');
        break;
      default:
        this.close(call, null, `The call ended (${end.reason})`);
    }
  }

  /** The other side hung up — or the connection broke. */
  private disconnected(call: LiveCall, socket: RelaySocket): void {
    if (call.socket !== socket) return;
    call.socket = null;
    if (call.closed) return;
    if (!call.conversation) {
      // It opened a connection and said nothing. It may try again.
      return;
    }
    // Nothing more can be said or heard. Why the line is down comes in a
    // moment, as an event; the call is ended in any case.
    this.hearOut(call);
    call.cutOff = true;
    if (call.troubleAt !== null && Date.now() - call.troubleAt > BROKEN_WITHIN_MS) call.troubleAt = null;
    if (call.callId) void this.hangUp(call.callId);
    this.watch(call, this.options.reasonAtMostMs ?? REASON_AT_MOST_MS, () => {
      this.close(call, this.broke(call) ? 'technical' : null, 'The connection ended');
    });
  }

  /** The last thing they said may have been that they do not want to be called again. */
  private hearOut(call: LiveCall): void {
    const { conversation, task } = call;
    if (!conversation || call.heardOut) return;
    call.heardOut = true;
    conversation.stop();
    // Where it is clear already, it has been kept already.
    if (!conversation.hasObjected && conversation.hasLastWords) {
      this.lastWords.judge(task, (signal) => conversation.objectedAtLast(signal));
    }
  }

  // MARK: - The end

  /** Silences the call and closes its connection, without a word about the task. */
  private shut(call: LiveCall): void {
    call.conversation?.stop();
    call.closed = true;
    if (call.timer) clearTimeout(call.timer);
    call.timer = null;
    const { socket } = call;
    call.socket = null;
    // What was sent last still has to get there.
    if (socket) setTimeout(() => socket.close(), 500).unref();
    setTimeout(() => this.forget(call), REMEMBERED_MS).unref();
  }

  /** Closes the task with what came of the call. */
  private close(call: LiveCall, errorCode: CallErrorCode | null, detail: string): void {
    if (call.closed) return;
    this.shut(call);
    const lines = call.conversation?.transcript() ?? [];
    const spoke = lines.some((line) => line.role === 'other');
    const seconds = call.answeredAt ? Math.round((Date.now() - call.answeredAt) / 1000) : 0;
    const { id } = call.task;
    if (call.cancelled) return; // The engine closes it: it knows who hung up.
    if (spoke && errorCode !== 'voicemail') {
      this.options.update(
        id,
        {
          status: 'completed',
          lines,
          durationSeconds: seconds,
          ...(errorCode ? { errorCode, error: detail } : {}),
        },
        { lineOpenSeconds: seconds, ownRecord: true },
      );
      return;
    }
    // Connected, and nobody said a word: for the user, nobody was there.
    const code = errorCode ?? 'no_answer';
    this.options.update(
      id,
      {
        status: 'failed',
        ...(lines.length > 0 ? { lines } : {}),
        errorCode: code,
        error: errorCode ? detail : 'Nobody spoke on the other side',
        ...(NOBODY.includes(code) ? { outcome: 'no_answer' } : {}),
      },
      { lineOpenSeconds: seconds, ownRecord: true },
    );
  }

  private async hangUp(callId: string): Promise<void> {
    const delays = this.options.hangUpDelaysMs ?? HANG_UP_DELAYS_MS;
    let last: unknown;
    for (const delay of delays) {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay).unref());
      try {
        await this.options.line.hangUp(callId);
        return;
      } catch (error) {
        last = error;
      }
    }
    this.options.log(
      `A call could not be ended: ${reasonOf(last)}. It ends by itself at the time limit of ${this.options.maxCallMinutes} minutes.`,
    );
  }

  // MARK: - Small things

  /** The call has got its id — from the answer to the request, or from whatever came first. */
  private know(call: LiveCall, callId: string): void {
    if (call.callId) return;
    call.callId = callId;
    this.byCallId.set(callId, call);
    this.options.update(call.task.id, { providerCallId: callId });
    if (!call.answeredAt && !call.closed) {
      this.watch(call, RING_AT_MOST_MS, () => this.neverAnswered(call));
    }
  }

  private watch(call: LiveCall, ms: number, action: () => void): void {
    if (call.timer) clearTimeout(call.timer);
    call.timer = setTimeout(() => {
      call.timer = null;
      if (!call.closed) action();
    }, ms);
    call.timer.unref();
  }

  private forget(call: LiveCall): void {
    if (call.timer) clearTimeout(call.timer);
    this.byToken.delete(call.token);
    this.byTask.delete(call.task.id);
    if (call.callId) this.byCallId.delete(call.callId);
  }
}
