import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import { dirname } from 'node:path';
import { nextWithinHours } from './clock.js';
import type { Config, HostedConfig } from './config.js';
import { EVERYBODY, dayOf, monthOf, type Account, type TaskStore } from './db.js';
import type { CallErrorCode, SecretaryTask } from './types.js';

/**
 * What one server for everybody (HOSTED=true) needs and a server of one's own
 * does not: users who are strangers to each other and to the owner, a bill
 * the owner pays for all of them, and a log that must not tell who called
 * whom.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** How often one user may have the same number rung in 24 hours ... */
const SAME_NUMBER_PER_USER = 3;
/** ... and how often everybody together may. A person is not to be rung all day. */
const SAME_NUMBER_IN_ALL = 8;
/** A busy line counts half: as a rule no phone rang, but some say "busy" when a call is turned away. */
const BUSY_LINE = 0.5;
/** With one of these the call never got as far as a phone. */
const NEVER_RANG: CallErrorCode[] = ['invalid_number', 'blocked', 'provider_account'];
/** Tries per user and day, whether anybody picks up or not. */
const TRIES_PER_DAY = 10;
/**
 * Tries of everybody together. Each is read by Claude before a call is
 * placed, and that costs, too: so there are only some more than calls.
 */
const TRIES_PER_CALL = 5;
const TRIES_AT_LEAST = 50;
/** Letters that came to nothing, and that one user gets back in a month. More of them is a program at work. */
const LETTERS_GIVEN_BACK = 5;
/**
 * What Claude writes for an ordinary letter costs no more than this many
 * tokens. A longer one counts as several of everybody's: their number is what
 * keeps the bill within what the owner expects.
 */
const TOKENS_PER_LETTER = 3_000;
/** Practice calls per user and day. They cost nothing but room in the database. */
const PRACTICE_PER_DAY = 20;
/** What one user can keep here. A person never gets there; a program could fill the disk. */
const TASKS_PER_USER = 300;
/** New keys given to one internet connection in 24 hours. Families share one, and so do offices. */
const NEW_USERS_PER_CONNECTION = 20;
/** ... and to all that begin alike (IPv6): one person can have 256 of them for nothing. */
const NEW_USERS_PER_BLOCK = 40;
/**
 * Tries, and letters, from one internet connection in 24 hours, however many
 * keys it has: whoever collects some cannot use up what there is for all.
 */
const PER_CONNECTION = 20;
/**
 * What somebody has put on their list stays longer than what is done — it may
 * be about an appointment next autumn. In days.
 */
export const ON_THE_LIST_DAYS = 365;
/** Requests per user and minute. The app asks about once a second during a call. */
const REQUESTS_PER_MINUTE = 240;

// MARK: - A disk that lasts

/** Whether the data is on a disk of its own, rather than inside the container. */
function onItsOwnDisk(path: string): boolean {
  try {
    return statSync(dirname(path)).dev !== statSync('/').dev;
  } catch {
    return false;
  }
}

/**
 * What to do so that the data outlives the next restart. Null where it does,
 * and where that cannot be told: only at a hosting service this server knows
 * is everything outside such a disk sure to be lost.
 */
export function diskAdvice(config: Config): string | null {
  const platform = config.hosted?.platform;
  if (!platform || onItsOwnDisk(config.dbPath)) return null;
  const folder = dirname(config.dbPath);
  const how = {
    Sliplane: `In Sliplane, open this service → Volumes → Attach a volume, mount path ${folder}.`,
    Render: `In Render, open this service → Disks → Add disk, mount path ${folder}.`,
  }[platform];
  return `${folder} is not a lasting disk: everything is lost at the next restart, and an iPhone that was here before then cannot get in. ${how}`;
}

// MARK: - Keys

/** What is kept of a key: enough to recognise it, not enough to use it. */
export function fingerprint(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** The short number a user goes by in the log. It leads to nobody by itself. */
export function shortNumber(accountId: string): string {
  return accountId.slice(0, 8);
}

// MARK: - A log that names nobody

/** "+493012345678" → "+49…78": enough to find a call somebody complains about. */
export function maskedNumber(number: string | null): string {
  if (!number) return 'an unknown number';
  return number.length > 6 ? `${number.slice(0, 3)}…${number.slice(-2)}` : '…';
}

/** Takes phone numbers out of a sentence that is meant for the log. */
export function withoutNumbers(text: string): string {
  return text.replace(/\+?\d(?:[\s()./-]{0,2}\d){6,}/g, '[number]');
}

// MARK: - Who is asking

/** Addresses no user can have: what stands in front of this server, or next to it. */
const NOT_ON_THE_INTERNET = new BlockList();
for (const [network, prefix] of [
  ['10.0.0.0', 8],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) {
  NOT_ON_THE_INTERNET.addSubnet(network, prefix, 'ipv4');
}
NOT_ON_THE_INTERNET.addAddress('::1', 'ipv6');
NOT_ON_THE_INTERNET.addSubnet('fc00::', 7, 'ipv6');
NOT_ON_THE_INTERNET.addSubnet('fe80::', 10, 'ipv6');

function isOnTheInternet(address: string): boolean {
  const kind = isIP(address);
  return kind !== 0 && !NOT_ON_THE_INTERNET.check(address, kind === 4 ? 'ipv4' : 'ipv6');
}

/**
 * The address a request came from, as proxies write it: perhaps in brackets,
 * perhaps with a port, perhaps as a list. Everybody on the way adds to the
 * end of the list, so what a stranger has invented is at its beginning, and
 * the hosting company's own machines are at its end.
 */
function addressIn(value: string): string | null {
  const addresses = value.split(',').map((entry) =>
    entry
      .trim()
      .replace(/^\[(.+)\](?::\d+)?$/, '$1')
      .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')
      .replace(/^::ffff:(?=\d+\.)/i, ''),
  );
  return addresses.reverse().find(isOnTheInternet) ?? null;
}

/**
 * The internet connection a request comes from, for counting only: it is kept
 * in memory for a day and never written down. Null when it cannot be told —
 * better no answer than the address of the hosting service's own machinery,
 * which would make all users look like one.
 */
export function connectionOf(
  headers: Record<string, string | string[] | undefined>,
  socketAddress: string | undefined,
  addressHeader: string | null,
): string | null {
  const given = addressHeader ? headers[addressHeader] : socketAddress;
  const plain = addressIn((Array.isArray(given) ? given.join(',') : given) ?? '');
  if (plain === null || isIP(plain) === 4) return plain;
  // One home has a whole range of IPv6 networks to itself, and a phone changes
  // its address all the time; the first 56 bits say which connection it is.
  const [head = '', tail] = plain.toLowerCase().split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0');
  const groups = [...left, ...zeros, ...right].map((group) => group.padStart(4, '0'));
  return [...groups.slice(0, 3), groups[3]?.slice(0, 2)].join(':');
}

/** Counts events per key over a sliding time, in memory only. */
export class RateLimit {
  private readonly events = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const since = this.now() - this.windowMs;
    const kept = (this.events.get(key) ?? []).filter((at) => at > since);
    if (kept.length > 0) this.events.set(key, kept);
    else this.events.delete(key);
    return kept;
  }

  full(key: string): boolean {
    return this.recent(key).length >= this.limit;
  }

  note(key: string): void {
    // Cannot grow without end, however many different keys turn up.
    if (this.events.size > 20_000) {
      this.forgetTheOld();
      if (this.events.size > 20_000) this.events.clear();
    }
    this.events.set(key, [...this.recent(key), this.now()]);
  }

  /** Takes back the last one that was counted. */
  takeBack(key: string): void {
    const events = this.recent(key).slice(0, -1);
    if (events.length > 0) this.events.set(key, events);
    else this.events.delete(key);
  }

  /** Drops whoever has not been here within the window. */
  forgetTheOld(): void {
    for (const known of [...this.events.keys()]) this.recent(known);
  }

  /** How many are remembered at the moment. */
  get size(): number {
    return this.events.size;
  }

  /** Counts one more and says whether it was still within the limit. */
  allow(key: string): boolean {
    if (this.full(key)) return false;
    this.note(key);
    return true;
  }
}

// MARK: - What may still be done this month

/** Why something is not done, in the shape every refusal of this server has. */
export interface Refusal {
  status: number;
  code: string;
  error: string;
  used?: number;
  limit?: number;
  /** When it will be possible again, if that is a matter of time. */
  resetsAt?: string;
}

/** One internet connection has had its share for today. */
const CONNECTION_FULL: Refusal = {
  status: 429,
  code: 'connection_full',
  error: 'Too many requests from this internet connection today',
};

/** One user's month: how much of it is used, and how much there is. */
export interface Share {
  used: number;
  limit: number;
  /** Nothing goes for anybody until then: what all users have together is used up. */
  pausedUntil?: string;
}

export interface Usage {
  calls: Share;
  letters: Share;
  /** The first moment of next month: everybody starts at zero again. */
  resetsAt: string;
}

export interface Totals {
  calls: number;
  minutes: number;
  minutesLimit: number;
  letters: number;
  lettersLimit: number;
  users: number;
}

/** A call of the last 24 hours. */
interface RecentCall {
  task: string;
  at: number;
  account: string;
  number: string;
  /** The day it is counted under. */
  day: string;
  /** How much of a call it is for whoever is rung. */
  weight: number;
}

function weightOf(task: SecretaryTask): number {
  return task.errorCode === 'busy' ? BUSY_LINE : 1;
}

/** Whether it is sure that no phone rang. */
function neverRang(task: SecretaryTask): boolean {
  if (task.status !== 'failed' || task.errorCode === null) return false;
  return NEVER_RANG.includes(task.errorCode) || (task.errorCode === 'provider_error' && !task.providerCallId);
}

/**
 * Keeps the server within what its owner is willing to pay, and each user
 * within their share of it. A conversation counts towards a user's month once
 * it has taken place: a busy line or an empty office costs nobody one of
 * their calls. What the owner pays for — every started minute, every letter —
 * counts towards the month of the whole server in any case.
 */
export class Allowance {
  private readonly limits: HostedConfig;
  private readonly newUsers: RateLimit;
  private readonly newUsersOfBlock: RateLimit;
  private readonly requests: RateLimit;
  private readonly triesFrom: RateLimit;
  private readonly lettersFrom: RateLimit;
  /** So that nobody is rung again and again. The oldest comes first. */
  private recentCalls: RecentCall[] = [];
  /**
   * Under which name calls are counted. Those that are only acted out, before
   * there is a phone service, have one of their own: nobody's first real call
   * is refused because of them.
   */
  private readonly calls: 'calls' | 'acted';

  constructor(
    private readonly store: TaskStore,
    private readonly config: Config,
    hosted: HostedConfig,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.limits = hosted;
    this.calls = config.provider === 'mock' ? 'acted' : 'calls';
    const clock = () => this.now().getTime();
    this.newUsers = new RateLimit(NEW_USERS_PER_CONNECTION, DAY_MS, clock);
    this.newUsersOfBlock = new RateLimit(NEW_USERS_PER_BLOCK, DAY_MS, clock);
    this.requests = new RateLimit(REQUESTS_PER_MINUTE, 60_000, clock);
    this.triesFrom = new RateLimit(PER_CONNECTION, DAY_MS, clock);
    this.lettersFrom = new RateLimit(PER_CONNECTION, DAY_MS, clock);
    // A restart does not make anybody forget that they have been rung.
    for (const task of store.listCallsSince(new Date(clock() - DAY_MS).toISOString())) {
      if (!task.phoneNumber || task.simulated !== (config.provider === 'mock') || neverRang(task)) continue;
      this.remember(task, new Date(task.createdAt), weightOf(task));
    }
  }

  // MARK: Letting phones in

  /** A new phone asks for a key. */
  admit(connection: string | null): { key: string; account: Account } | Refusal {
    const today = dayOf(this.now());
    if (this.store.counter(EVERYBODY, today, 'users') >= this.limits.newUsersPerDay) {
      return {
        status: 429,
        code: 'server_full',
        error: 'No more new phones are let in today',
        resetsAt: this.tomorrow(),
      };
    }
    if (connection !== null) {
      const block = connection.includes(':') ? connection.split(':', 3).join(':') : null;
      if (block !== null && this.newUsersOfBlock.full(block)) return CONNECTION_FULL;
      if (!this.newUsers.allow(connection)) return CONNECTION_FULL;
      if (block !== null) this.newUsersOfBlock.note(block);
    }
    const key = randomBytes(32).toString('base64url');
    const account = this.store.createAccount(randomUUID(), fingerprint(key), this.now());
    this.store.addToCounter(EVERYBODY, today, 'users');
    this.store.addToCounter(EVERYBODY, monthOf(this.now()), 'users');
    return { key, account };
  }

  /** The owner of this server has shut this user out. */
  isBlocked(account: string): boolean {
    return this.limits.blockedUsers.includes(shortNumber(account));
  }

  /** Whose request this is — or why it is turned away. `evenIfBlocked`: for what everybody has a right to. */
  recognise(key: string, { evenIfBlocked = false }: { evenIfBlocked?: boolean } = {}): Account | Refusal {
    const account = this.store.accountByKey(fingerprint(key));
    if (!account) return { status: 401, code: 'key_invalid', error: 'This key is not known here' };
    const blocked = this.isBlocked(account.id);
    if (blocked && !evenIfBlocked) {
      return { status: 403, code: 'user_blocked', error: 'This user has been shut out' };
    }
    // Being turned away again and again is no use: what is left of them grows old all the same.
    if (!blocked) this.store.noteSeen(account, this.now());
    if (!this.requests.allow(account.id)) {
      return { status: 429, code: 'slow_down', error: 'Too many requests' };
    }
    return account;
  }

  /** Why nothing more is written down for this user, or null. Holds for every kind of task. */
  refuseTask(account: string): Refusal | null {
    if (this.store.countTasks(account) < TASKS_PER_USER) return null;
    return {
      status: 429,
      code: 'list_full',
      error: `At most ${TASKS_PER_USER} tasks are kept`,
      limit: TASKS_PER_USER,
    };
  }

  // MARK: Calls

  usage(account: string): Usage {
    const month = monthOf(this.now());
    const callsPausedUntil = this.callsPausedUntil();
    const lettersPausedUntil = this.lettersPausedUntil();
    return {
      calls: {
        // A call that is going on is taken; it is given back if nobody answers.
        used: this.store.counter(account, month, this.calls) + this.store.countActiveCalls(account),
        limit: this.limits.callsPerUser,
        ...(callsPausedUntil ? { pausedUntil: callsPausedUntil } : {}),
      },
      letters: {
        used: this.store.counter(account, month, 'letters'),
        limit: this.limits.lettersPerUser,
        ...(lettersPausedUntil ? { pausedUntil: lettersPausedUntil } : {}),
      },
      resetsAt: this.nextMonth(),
    };
  }

  /** The longest a call can take, in minutes the owner pays for: started ones count in full. */
  private get longestCall(): number {
    return Math.ceil(this.config.maxCallMinutes);
  }

  private minutesUsed(): number {
    return this.store.counter(EVERYBODY, monthOf(this.now()), 'seconds') / 60;
  }

  /** Until when no call is placed for anybody, because what there is for all is used up. */
  private callsPausedUntil(): string | null {
    if (this.minutesUsed() + this.longestCall > this.limits.minutesPerMonth) return this.nextMonth();
    const today = dayOf(this.now());
    const { maxCallsPerDay } = this.config;
    const tries = Math.max(TRIES_AT_LEAST, maxCallsPerDay * TRIES_PER_CALL);
    return this.store.counter(EVERYBODY, today, this.calls) >= maxCallsPerDay ||
      this.store.counter(EVERYBODY, today, 'tries') >= tries
      ? this.tomorrow()
      : null;
  }

  private lettersPausedUntil(): string | null {
    const used = this.store.counter(EVERYBODY, monthOf(this.now()), 'letters');
    return used >= this.limits.lettersPerMonth ? this.nextMonth() : null;
  }

  /** The owner's own phone, for trying things out. */
  private isForTesting(number: string | null): boolean {
    return number !== null && this.config.testNumbers.includes(number);
  }

  /** Why this call is not placed now, or null if it may be. */
  refuseCall(
    account: string,
    number: string,
    {
      connection = null,
      triesCounted = false,
    }: {
      connection?: string | null;
      /** Asked a second time for a try that has been counted already. */
      triesCounted?: boolean;
    } = {},
  ): Refusal | null {
    if (this.store.countActiveCalls(account) > 0) {
      return { status: 409, code: 'call_running', error: 'One call at a time' };
    }
    const testing = this.isForTesting(number);
    const { calls, resetsAt } = this.usage(account);
    if (!testing && calls.used >= calls.limit) {
      return {
        status: 429,
        code: 'calls_used_up',
        error: `This month's ${calls.limit} calls are used up`,
        used: calls.used,
        limit: calls.limit,
        resetsAt,
      };
    }
    // Never fewer than the month allows: whoever has 30 calls may use them today.
    const tries = Math.max(TRIES_PER_DAY, this.limits.callsPerUser);
    if (
      !triesCounted &&
      !testing &&
      this.store.counter(account, dayOf(this.now()), 'tries') >= tries
    ) {
      return {
        status: 429,
        code: 'too_many_tries',
        error: `At most ${tries} tries a day`,
        limit: tries,
        resetsAt: this.tomorrow(),
      };
    }
    if (!triesCounted && !testing && connection !== null && this.triesFrom.full(connection)) {
      return CONNECTION_FULL;
    }
    // The last try there is may still become a call.
    if (calls.pausedUntil && !(triesCounted && this.onlyTriesAreGone())) {
      return {
        status: 429,
        code: 'service_limit',
        error: 'The calls of this server are used up for now',
        resetsAt: calls.pausedUntil,
      };
    }
    const freeAt = testing ? null : this.mayBeRungAgainAt(account, number);
    if (freeAt !== null) {
      return {
        status: 429,
        code: 'called_often',
        error: 'This number has been called several times in the last 24 hours',
        resetsAt: freeAt,
      };
    }
    // The ceiling holds even if every call that is going on, and this one,
    // runs as long as a call can.
    const held = this.store.countActiveCalls() * this.longestCall;
    if (this.minutesUsed() + held + this.longestCall > this.limits.minutesPerMonth) {
      return {
        status: 429,
        code: 'lines_busy',
        error: 'The calls that are going on may need all the minutes that are left',
        resetsAt: new Date(this.now().getTime() + this.longestCall * 60_000).toISOString(),
      };
    }
    return null;
  }

  /** Nothing is used up but the tries of today: this one was the last of them. */
  private onlyTriesAreGone(): boolean {
    return (
      this.minutesUsed() + this.longestCall <= this.limits.minutesPerMonth &&
      this.store.counter(EVERYBODY, dayOf(this.now()), this.calls) < this.config.maxCallsPerDay
    );
  }

  /** When this number may be rung again for this user. Null if it may be now. */
  private mayBeRungAgainAt(account: string, number: string): string | null {
    const lately = this.callsLately().filter((call) => call.number === number);
    const own = lately.filter((call) => call.account === account);
    const at = Math.max(belowAt(lately, SAME_NUMBER_IN_ALL), belowAt(own, SAME_NUMBER_PER_USER));
    if (at === 0) return null;
    const hours = this.config.callingHours;
    const free = new Date(at);
    return (hours ? nextWithinHours(number, hours, free) : free).toISOString();
  }

  /** One try, whatever comes of it — even a request that is turned down costs something. */
  tries(account: string, number: string, connection: string | null = null): void {
    const today = dayOf(this.now());
    this.count(EVERYBODY, today, 'tries');
    if (this.isForTesting(number)) return;
    this.count(account, today, 'tries');
    if (connection !== null) this.triesFrom.note(connection);
  }

  /** Nobody looked at the request: Claude was away. That is no try of the user's, and costs nothing. */
  tryGivenBack(account: string, number: string, connection: string | null = null): void {
    const today = dayOf(this.now());
    this.count(EVERYBODY, today, 'tries', -1);
    if (this.isForTesting(number)) return;
    this.count(account, today, 'tries', -1);
    if (connection !== null) this.triesFrom.takeBack(connection);
  }

  callStarts(task: SecretaryTask): void {
    this.remember(task, this.now(), 1);
    this.count(EVERYBODY, dayOf(this.now()), this.calls);
  }

  /** The phone company did not take the call: no phone rang, so it takes nothing from anybody. */
  callNotPlaced(task: SecretaryTask): void {
    const call = this.recentCalls.find((entry) => entry.task === task.id);
    if (!call) return;
    this.recentCalls = this.recentCalls.filter((entry) => entry !== call);
    this.count(EVERYBODY, call.day, this.calls, -1);
  }

  /** The call is over. `seconds`: how long the line was open, conversation or not. */
  callEnded(task: SecretaryTask, seconds: number): void {
    const month = monthOf(this.now());
    // As it is billed: every minute that was started, and none past the time limit.
    const minutes = Math.min(Math.ceil(seconds / 60), this.longestCall);
    this.count(EVERYBODY, month, 'seconds', minutes * 60);
    if (minutes === 0 && neverRang(task)) this.callNotPlaced(task);
    const call = this.recentCalls.find((entry) => entry.task === task.id);
    if (call) call.weight = weightOf(task);
    // A conversation counts; a line that broke down in the middle does not.
    if (task.status !== 'completed' || task.errorCode === 'technical') return;
    if (!this.isForTesting(task.phoneNumber)) this.count(task.deviceId, month, this.calls);
    this.count(EVERYBODY, month, this.calls);
  }

  /**
   * Why there is no practice call now, or null. It takes nothing from the
   * month, and is there even when no real call can be placed.
   */
  refusePractice(account: string): Refusal | null {
    if (this.store.countActivePracticeCalls(account) > 0) {
      return { status: 409, code: 'call_running', error: 'One call at a time' };
    }
    const today = dayOf(this.now());
    if (this.store.counter(account, today, 'practice') >= PRACTICE_PER_DAY) {
      return {
        status: 429,
        code: 'too_many_tries',
        error: `At most ${PRACTICE_PER_DAY} practice calls a day`,
        limit: PRACTICE_PER_DAY,
        resetsAt: this.tomorrow(),
      };
    }
    return null;
  }

  practiceStarts(account: string): void {
    this.store.addToCounter(account, dayOf(this.now()), 'practice');
  }

  // MARK: Letters, messages, forms

  refuseLetter(account: string, connection: string | null = null): Refusal | null {
    if (connection !== null && this.lettersFrom.full(connection)) return CONNECTION_FULL;
    const { letters, resetsAt } = this.usage(account);
    if (letters.used >= letters.limit) {
      return {
        status: 429,
        code: 'letters_used_up',
        error: `This month's ${letters.limit} letters are used up`,
        used: letters.used,
        limit: letters.limit,
        resetsAt,
      };
    }
    if (letters.pausedUntil) {
      return {
        status: 429,
        code: 'service_limit',
        error: 'The letters of this server are used up for this month',
        resetsAt: letters.pausedUntil,
      };
    }
    return null;
  }

  /**
   * A letter has been taken on. It counts from this moment on, and whoever
   * deletes it while Claude is at work does not get it back.
   */
  letterTaken(account: string, connection: string | null = null): void {
    if (connection !== null) this.lettersFrom.note(connection);
    const month = monthOf(this.now());
    this.count(account, month, 'letters');
    this.count(EVERYBODY, month, 'letters');
  }

  /** Claude is done with a letter. For the user it is one, however long it was. */
  letterWritten(tokens: number): void {
    const more = Math.ceil(tokens / TOKENS_PER_LETTER) - 1;
    if (more > 0) this.count(EVERYBODY, monthOf(this.now()), 'letters', more);
  }

  /**
   * Nothing came of a letter. The user has it back; a few times a month, if
   * Claude has worked on it, for that has to be paid.
   */
  letterFailed(account: string, tokens: number): void {
    const month = monthOf(this.now());
    if (tokens > 0) {
      this.letterWritten(tokens);
      if (this.store.counter(account, month, 'given back') >= LETTERS_GIVEN_BACK) return;
      this.count(account, month, 'given back');
    } else {
      this.count(EVERYBODY, month, 'letters', -1);
    }
    this.count(account, month, 'letters', -1);
  }

  // MARK: For the owner

  totals(): Totals {
    const month = monthOf(this.now());
    return {
      calls: this.store.counter(EVERYBODY, month, this.calls),
      minutes: Math.ceil(this.minutesUsed()),
      minutesLimit: this.limits.minutesPerMonth,
      letters: this.store.counter(EVERYBODY, month, 'letters'),
      lettersLimit: this.limits.lettersPerMonth,
      users: this.store.countAccounts(),
    };
  }

  /** Deletes what has been here long enough. Returns how many tasks went. */
  cleanUp(): number {
    const now = this.now();
    const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
    const { keepDays } = this.limits;
    const deleted = this.store.deleteTasksBefore(daysAgo(keepDays), daysAgo(Math.max(keepDays, ON_THE_LIST_DAYS)));
    this.store.forgetTheOld(now, (account) => this.isBlocked(account));
    return deleted;
  }

  /**
   * Internet connections and called numbers are remembered for a day, not
   * longer: that is what the privacy policy says. To be called every minute.
   */
  forgetYesterday(): void {
    const limits = [this.newUsers, this.newUsersOfBlock, this.triesFrom, this.lettersFrom, this.requests];
    for (const limit of limits) limit.forgetTheOld();
    this.callsLately();
  }

  /** How many of them are remembered at the moment. */
  get remembered(): { connections: number; calls: number } {
    return {
      connections:
        this.newUsers.size + this.newUsersOfBlock.size + this.triesFrom.size + this.lettersFrom.size,
      calls: this.recentCalls.length,
    };
  }

  /** Adds to a counter, or takes away what is there. It never falls below zero. */
  private count(account: string, period: string, name: string, amount = 1): void {
    if (amount < 0 && this.store.counter(account, period, name) < -amount) return;
    this.store.addToCounter(account, period, name, amount);
  }

  private remember(task: SecretaryTask, at: Date, weight: number): void {
    if (!task.phoneNumber) return;
    this.recentCalls.push({
      task: task.id,
      at: at.getTime(),
      account: task.deviceId,
      number: task.phoneNumber,
      day: dayOf(at),
      weight,
    });
  }

  private callsLately(): RecentCall[] {
    const since = this.now().getTime() - DAY_MS;
    this.recentCalls = this.recentCalls.filter((call) => call.at > since);
    return this.recentCalls;
  }

  private nextMonth(): string {
    const now = this.now();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
  }

  private tomorrow(): string {
    const now = this.now();
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    ).toISOString();
  }
}

/**
 * When fewer than `most` of these calls, the oldest first, are less than a day
 * old. 0 if that is so already.
 */
function belowAt(calls: RecentCall[], most: number): number {
  let weight = calls.reduce((sum, call) => sum + call.weight, 0);
  let at = 0;
  for (const call of calls) {
    if (weight < most) break;
    weight -= call.weight;
    at = call.at + DAY_MS;
  }
  return at;
}

export function isRefusal(value: object): value is Refusal {
  return 'code' in value && 'status' in value;
}
