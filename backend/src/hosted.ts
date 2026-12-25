import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { isIP } from 'node:net';
import { dirname } from 'node:path';
import type { Config, HostedConfig } from './config.js';
import { EVERYBODY, dayOf, monthOf, type Account, type TaskStore } from './db.js';
import type { SecretaryTask } from './types.js';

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
/** Tries per user and day, whether anybody picks up or not. */
const TRIES_PER_DAY = 10;
/**
 * Tries of everybody together. Each is read by Claude before a call is
 * placed, and that costs, too: so there are only some more than calls.
 */
const TRIES_PER_CALL = 5;
const TRIES_AT_LEAST = 50;
const TRIES_WITHOUT_LIMIT = 500;
/** Practice calls per user and day. They cost nothing but room in the database. */
const PRACTICE_PER_DAY = 20;
/** What one user can keep here. A person never gets there; a program could fill the disk. */
const TASKS_PER_USER = 300;
/** New keys given to one internet connection in 24 hours. Families share one, and so do offices. */
const NEW_USERS_PER_CONNECTION = 20;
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
  return `${folder} is not a lasting disk: everything is lost at the next restart. ${how}`;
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
  const address = (Array.isArray(given) ? given[0] : given)?.trim() ?? '';
  const plain = address.replace(/^::ffff:(?=\d+\.)/i, '');
  if (isIP(plain) === 4) return plain;
  if (isIP(plain) !== 6) return null;
  // One phone has a whole network of IPv6 addresses to itself and changes
  // them all the time; the first half says which connection it is.
  const [head = '', tail] = plain.toLowerCase().split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0');
  return [...left, ...zeros, ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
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
      for (const known of [...this.events.keys()]) this.recent(known);
      if (this.events.size > 20_000) this.events.clear();
    }
    this.events.set(key, [...this.recent(key), this.now()]);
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

export interface Usage {
  calls: { used: number; limit: number };
  letters: { used: number; limit: number };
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

/**
 * Keeps the server within what its owner is willing to pay, and each user
 * within their share of it. A conversation counts towards a user's month once
 * it has taken place: a busy line or an empty office costs nobody one of
 * their calls. What the owner pays for — every minute, every letter — counts
 * towards the month of the whole server in any case.
 */
export class Allowance {
  private readonly limits: HostedConfig;
  private readonly newUsers: RateLimit;
  private readonly requests: RateLimit;
  /** The calls of the last 24 hours, so that nobody is rung again and again. */
  private recentCalls: Array<{ at: number; account: string; number: string }> = [];

  constructor(
    private readonly store: TaskStore,
    private readonly config: Config,
    hosted: HostedConfig,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.limits = hosted;
    const clock = () => this.now().getTime();
    this.newUsers = new RateLimit(NEW_USERS_PER_CONNECTION, DAY_MS, clock);
    this.requests = new RateLimit(REQUESTS_PER_MINUTE, 60_000, clock);
    // A restart does not make anybody forget that they have been rung.
    for (const task of store.listCallsSince(new Date(clock() - DAY_MS).toISOString())) {
      if (!task.phoneNumber) continue;
      this.recentCalls.push({
        at: Date.parse(task.createdAt),
        account: task.deviceId,
        number: task.phoneNumber,
      });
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
    if (connection !== null && !this.newUsers.allow(connection)) {
      return {
        status: 429,
        code: 'slow_down',
        error: 'Too many new phones from this internet connection today',
      };
    }
    const key = randomBytes(32).toString('base64url');
    const account = this.store.createAccount(randomUUID(), fingerprint(key), this.now());
    this.store.addToCounter(EVERYBODY, today, 'users');
    this.store.addToCounter(EVERYBODY, monthOf(this.now()), 'users');
    return { key, account };
  }

  /** Whose request this is — or why it is turned away. */
  recognise(key: string): Account | Refusal {
    const account = this.store.accountByKey(fingerprint(key), this.now());
    if (!account) return { status: 401, code: 'key_invalid', error: 'This key is not known here' };
    if (this.limits.blockedUsers.includes(shortNumber(account.id))) {
      return { status: 403, code: 'user_blocked', error: 'This user has been shut out' };
    }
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
    return {
      calls: {
        // A call that is going on is taken; it is given back if nobody answers.
        used: this.store.counter(account, month, 'calls') + this.store.countActiveCalls(account),
        limit: this.limits.callsPerUser,
      },
      letters: {
        used: this.store.counter(account, month, 'letters') + this.store.countQueuedDocuments(account),
        limit: this.limits.lettersPerUser,
      },
      resetsAt: this.nextMonth(),
    };
  }

  /** Why this call is not placed now, or null if it may be. */
  refuseCall(
    account: string,
    number: string,
    /** Asked a second time for a try that has been counted already. */
    { triesCounted = false }: { triesCounted?: boolean } = {},
  ): Refusal | null {
    if (this.store.countActiveCalls(account) > 0) {
      return { status: 409, code: 'call_running', error: 'One call at a time' };
    }
    const { calls, resetsAt } = this.usage(account);
    if (calls.used >= calls.limit) {
      return {
        status: 429,
        code: 'calls_used_up',
        error: `This month's ${calls.limit} calls are used up`,
        used: calls.used,
        limit: calls.limit,
        resetsAt,
      };
    }
    const today = dayOf(this.now());
    // Never fewer than the month allows: whoever has 30 calls may use them today.
    const tries = Math.max(TRIES_PER_DAY, this.limits.callsPerUser);
    if (!triesCounted && this.store.counter(account, today, 'tries') >= tries) {
      return {
        status: 429,
        code: 'too_many_tries',
        error: `At most ${tries} tries a day`,
        limit: tries,
        resetsAt: this.tomorrow(),
      };
    }
    const { maxCallsPerDay } = this.config;
    const triesInAll =
      maxCallsPerDay > 0 ? Math.max(TRIES_AT_LEAST, maxCallsPerDay * TRIES_PER_CALL) : TRIES_WITHOUT_LIMIT;
    if (!triesCounted && this.store.counter(EVERYBODY, today, 'tries') >= triesInAll) {
      return {
        status: 429,
        code: 'service_limit',
        error: 'The calls of this server are used up for today',
        resetsAt: this.tomorrow(),
      };
    }
    const lately = this.callsLately().filter((call) => call.number === number);
    if (
      lately.length >= SAME_NUMBER_IN_ALL ||
      lately.filter((call) => call.account === account).length >= SAME_NUMBER_PER_USER
    ) {
      return {
        status: 429,
        code: 'called_often',
        error: 'This number has been called several times in the last 24 hours',
      };
    }
    // The ceiling holds even if every call that is going on, and this one,
    // runs as long as a call can.
    const month = monthOf(this.now());
    const longest = Math.min(this.config.maxCallMinutes, this.limits.minutesPerMonth);
    const taken =
      this.store.counter(EVERYBODY, month, 'seconds') / 60 + this.store.countActiveCalls() * longest;
    if (this.limits.minutesPerMonth === 0 || taken + longest > this.limits.minutesPerMonth) {
      return {
        status: 429,
        code: 'service_limit',
        error: 'The calls of this server are used up for this month',
        resetsAt,
      };
    }
    if (
      this.config.maxCallsPerDay > 0 &&
      this.store.counter(EVERYBODY, today, 'calls') >= this.config.maxCallsPerDay
    ) {
      return {
        status: 429,
        code: 'service_limit',
        error: 'The calls of this server are used up for today',
        resetsAt: this.tomorrow(),
      };
    }
    return null;
  }

  /** One try, whatever comes of it — even a request that is turned down costs something. */
  tries(account: string): void {
    const today = dayOf(this.now());
    this.store.addToCounter(account, today, 'tries');
    this.store.addToCounter(EVERYBODY, today, 'tries');
  }

  callStarts(account: string, number: string): void {
    this.recentCalls.push({ at: this.now().getTime(), account, number });
    this.store.addToCounter(EVERYBODY, dayOf(this.now()), 'calls');
  }

  /** The call is over. `seconds`: how long the line was open, conversation or not. */
  callEnded(task: SecretaryTask, seconds: number): void {
    const month = monthOf(this.now());
    this.store.addToCounter(EVERYBODY, month, 'seconds', seconds);
    // A conversation counts; a line that broke down in the middle does not.
    if (task.status !== 'completed' || task.errorCode === 'technical') return;
    this.store.addToCounter(task.deviceId, month, 'calls');
    this.store.addToCounter(EVERYBODY, month, 'calls');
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

  refuseLetter(account: string): Refusal | null {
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
    const month = monthOf(this.now());
    const taken =
      this.store.counter(EVERYBODY, month, 'letters') + this.store.countQueuedDocuments();
    if (taken >= this.limits.lettersPerMonth) {
      return {
        status: 429,
        code: 'service_limit',
        error: 'The letters of this server are used up for this month',
        resetsAt,
      };
    }
    return null;
  }

  /** The report writer was asked. Only a letter it delivered is one of the user's. */
  letterWritten(account: string, delivered: boolean): void {
    const month = monthOf(this.now());
    this.store.addToCounter(EVERYBODY, month, 'letters');
    if (delivered) this.store.addToCounter(account, month, 'letters');
  }

  // MARK: For the owner

  totals(): Totals {
    const month = monthOf(this.now());
    return {
      calls: this.store.counter(EVERYBODY, month, 'calls'),
      minutes: Math.ceil(this.store.counter(EVERYBODY, month, 'seconds') / 60),
      minutesLimit: this.limits.minutesPerMonth,
      letters: this.store.counter(EVERYBODY, month, 'letters'),
      lettersLimit: this.limits.lettersPerMonth,
      users: this.store.countAccounts(),
    };
  }

  /** Deletes what has been here long enough. Returns how many tasks went. */
  cleanUp(): number {
    const now = this.now();
    const before = new Date(now.getTime() - this.limits.keepDays * DAY_MS).toISOString();
    const deleted = this.store.deleteTasksBefore(before);
    this.store.forgetTheOld(now);
    return deleted;
  }

  private callsLately(): Array<{ at: number; account: string; number: string }> {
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

export function isRefusal(value: object): value is Refusal {
  return 'code' in value && 'status' in value;
}
