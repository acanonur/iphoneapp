import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CallEngine } from './calls.js';
import { lookAtAccount, type ClaudeSettings, type ClaudeTrouble } from './claude.js';
import { nextWithinHours, withinHours, zonesOf } from './clock.js';
import { keyRequired, type Config, type HostedConfig } from './config.js';
import { TaskStore, isDiskFull, roomAt } from './db.js';
import { PRACTICE_NUMBER, isPracticeNumber, refusalFor } from './destinations.js';
import { computerName, lanUrls } from './discovery.js';
import {
  isDocumentKind,
  processDocumentTask,
  scheduleResult,
  unworkedDocumentResult,
} from './documents.js';
import {
  Allowance,
  connectionOf,
  diskAdvice,
  isRefusal,
  maskedNumber,
  shortNumber,
  withoutNumbers,
  type Refusal,
} from './hosted.js';
import { browserLanguage, legalPage, type LegalPage } from './legal.js';
import { landingPage, pairPage, statusPage, type StatusItem } from './pairing.js';
import { preparePhone } from './phone-setup.js';
import {
  DISK_ALMOST_FULL,
  NO_ADDRESSES,
  NO_HOSTING_COMPANY,
  NO_PUBLISHER,
  RETELL_RECORDS,
  ownerAdvice,
  phoneProblem,
  serviceName,
  waitsForSetting,
  wrongSignature,
  type PhoneProblem,
  type PhoneService,
  type PhoneState,
} from './phone-state.js';
import { buildInboundVariables, type CallRecord } from './prompt.js';
import { MockProvider, type MockTimings } from './providers/mock.js';
import { RetellProvider, describeError, type RetellWebhookBody } from './providers/retell.js';
import { TelnyxLine, prepareTelnyx } from './providers/telnyx.js';
import { TwilioLine, prepareTwilio } from './providers/twilio.js';
import { RELAY_PATH, RelayCalls } from './relay/calls.js';
import type { Timings } from './relay/conversation.js';
import { NotPlaced } from './relay/line.js';
import { openRelayDoor } from './relay/socket.js';
import { verifyRetellSignature } from './retell-signature.js';
import { screenCall } from './screening.js';
import { isPracticeCall, newTask } from './tasks.js';
import {
  TASK_KINDS,
  isLanguage,
  type CallProvider,
  type Language,
  type Profile,
  type SecretaryTask,
  type TaskKind,
} from './types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /**
     * Whose request this is, once it has been let in: the phone's own id on a
     * server of one's own, the account its key belongs to on a server for
     * everybody. Whatever a request reads or changes is this owner's.
     */
    owner: string;
  }
}

/** The contract the app checks before it trusts a server: bump on breaking changes. */
export const API_VERSION = 2;

const E164_PATTERN = '^\\+[1-9][0-9]{6,14}$';
const LANGUAGE_ENUM = ['de', 'en', 'tr'];
/** A finished call carries word-level timestamps; allow room for a long one. */
const RETELL_BODY_LIMIT = 8 * 1024 * 1024;
/** Next to the database: the copy that a hosting service's backup finds whole. */
const COPY_NAME = 'copy-for-backup.db';
/** Under this name: the calls whose last words Claude has still to be asked about. */
const LAST_WORDS_SETTING = 'last_words_open';

/** What somebody wants done takes at least this many characters. */
const SHORTEST_GOAL = 4;
/** What somebody puts on their list: a line, not a letter. It is kept for long. */
const LONGEST_REMINDER = 1_000;

/** What a request may bring along. The longest letter there may be takes about half of it. */
const BODY_LIMIT = 256 * 1024;
/** Telnyx and Twilio report in a few hundred characters. */
const REPORT_LIMIT = 64 * 1024;
/** Somebody who has begun a request has to finish it. */
const REQUEST_WITHIN_MS = 30_000;
/** The server is being stopped: how long requests under way are waited for. Hanging up takes up to three seconds more. */
const LAST_ANSWERS_MS = 4_000;
/** Less room than this on the disk, and the owner is told. */
const LITTLE_ROOM = 200 * 1024 * 1024;

const CREATE_TASK_SCHEMA = {
  body: {
    type: 'object',
    required: ['goal'],
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: TASK_KINDS },
      // The app stops at 2,000 characters as a person counts them; an accent
      // or an emoji can be several of the units counted here.
      goal: { type: 'string', minLength: SHORTEST_GOAL, maxLength: 4000 },
      phoneNumber: { type: 'string', pattern: E164_PATTERN },
      language: { type: 'string', enum: LANGUAGE_ENUM },
      summaryLanguage: { type: 'string', enum: LANGUAGE_ENUM },
      userName: { type: 'string', maxLength: 100 },
      documentText: { type: 'string', maxLength: 40000 },
      todoWhen: { type: 'string', maxLength: 100 },
      dueAt: { type: 'string', maxLength: 40 },
    },
  },
} as const;

/** `/api/calls` predates the other kinds and still requires a destination. */
const CREATE_CALL_SCHEMA = {
  body: {
    ...CREATE_TASK_SCHEMA.body,
    required: ['goal', 'phoneNumber', 'language'],
  },
} as const;

const PROFILE_SCHEMA = {
  body: {
    type: 'object',
    additionalProperties: false,
    properties: {
      name: { type: ['string', 'null'], maxLength: 100 },
      language: { type: 'string', enum: LANGUAGE_ENUM },
      callLanguage: { type: ['string', 'null'], enum: [...LANGUAGE_ENUM, null] },
      answerCalls: { type: 'boolean' },
      answerNote: { type: ['string', 'null'], maxLength: 600 },
    },
  },
} as const;

const INCOMING_SCHEMA = {
  body: {
    type: ['object', 'null'],
    additionalProperties: false,
    properties: {
      language: { type: 'string', enum: LANGUAGE_ENUM },
    },
  },
} as const;

interface CreateTaskBody {
  kind?: TaskKind;
  goal: string;
  phoneNumber?: string;
  language?: Language;
  summaryLanguage?: Language;
  userName?: string;
  documentText?: string;
  todoWhen?: string;
  dueAt?: string;
}

interface ProfileBody {
  name?: string | null;
  language?: Language;
  callLanguage?: Language | null;
  answerCalls?: boolean;
  answerNote?: string | null;
}

export interface AppOptions {
  /** Overrides the provider chosen from config (used by tests). */
  provider?: CallProvider;
  /** Overrides how long each stage of a simulated call takes. */
  mockTimings?: Partial<MockTimings>;
  /** How long a document task simulates working before it resolves. */
  documentDelayMs?: number;
  /** Replaces the network layer of the Retell client (used by tests). */
  retellFetch?: typeof fetch;
  /** The same for Telnyx and Twilio (used by tests). */
  phoneFetch?: typeof fetch;
  /** Overrides how long a conversation on the phone waits for what (used by tests). */
  relayTimings?: Partial<Timings>;
  /** Overrides when Claude is asked again about somebody's last words (used by tests). */
  relayAskAgainMs?: number[];
  relayReasonAtMostMs?: number;
  /** How long requests under way are waited for when the server is stopped (used by tests). */
  lastAnswersMs?: number;
  /** Receives one plain sentence for each thing a person would want to know happened. */
  announce?: (line: string) => void;
  /** When to ask the phone service for a finished call's summary (used by tests). */
  analysisDelaysMs?: number[];
  /** When to try again to delete a call at the phone service (used by tests). */
  cleanupAgainMs?: number[];
  /** Replaces the network layer of the Claude client (used by tests). */
  claudeFetch?: typeof fetch;
  /** The time, for limits that run by the day and the month (used by tests). */
  now?: () => Date;
}

function minutesAndSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** What a task's new state means, in a sentence for the server's window. */
function progressLine(task: SecretaryTask): string | null {
  const note = task.simulated ? ' (simulated)' : '';
  if (task.kind !== 'call') {
    const what = { letter: 'Letter', message: 'Message', form: 'Form', followup: 'Follow-up', reminder: 'Reminder' }[
      task.kind
    ];
    switch (task.status) {
      case 'completed':
        return `${what}: done`;
      case 'draft':
        return `${what}: a draft is ready in the app`;
      case 'needs_input':
        return `${what}: waiting for an answer in the app`;
      case 'scheduled':
        return `${what}: scheduled`;
      case 'failed':
        return `${what}: not done — ${task.error ?? 'no reason given'}`;
      default:
        return null;
    }
  }
  const number = task.phoneNumber ?? 'an unknown number';
  if (task.direction === 'inbound') {
    // A call this server only heard of afterwards: say when it was.
    const rang = Date.parse(task.createdAt);
    const earlier = Number.isFinite(rang) && Date.now() - rang > 15 * 60_000;
    if (earlier) {
      if (task.status !== 'completed' && task.status !== 'failed') return null;
      const when = new Date(rang);
      const clock = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
      const day = when.toDateString() === new Date().toDateString() ? 'today' : `on ${when.toDateString().slice(0, 10)}`;
      return `Fetched a call from ${number} that was answered ${day} at ${clock} — a note is on its way to the app`;
    }
    switch (task.status) {
      case 'in_progress':
        return `Answering a call from ${number}${note}`;
      case 'completed':
        return `The call from ${number} is over — a note is on its way to the app${note}`;
      case 'failed':
        return `The call from ${number} ended: ${task.error ?? 'nothing was said'}${note}`;
      default:
        return null;
    }
  }
  switch (task.status) {
    case 'dialing':
      return `Calling ${number}${note}`;
    case 'in_progress':
      return `${number} picked up${note}`;
    case 'completed':
      return `The call to ${number} is over${
        task.durationSeconds != null ? ` (${minutesAndSeconds(task.durationSeconds)})` : ''
      }${note}`;
    case 'failed':
      return `The call to ${number} did not get through: ${task.error ?? task.errorCode ?? 'no reason given'}${note}`;
    default:
      return null;
  }
}

/**
 * The same for a server that strangers share. Its log is read by the owner,
 * who has no business knowing who called whom — but has to be able to find
 * the user somebody complains about, and to see what the month costs.
 */
function sharedProgressLine(task: SecretaryTask, allowance: Allowance): string | null {
  const who = `${shortNumber(task.deviceId)} `;
  const soFar = () => {
    const { minutes, minutesLimit, letters, lettersLimit } = allowance.totals();
    return `this month: ${minutes} of ${minutesLimit} minutes, ${letters} of ${lettersLimit} letters`;
  };
  if (task.kind !== 'call') {
    if (task.kind === 'followup' || task.kind === 'reminder') return null;
    switch (task.status) {
      case 'completed':
      case 'draft':
      case 'needs_input':
        return `${who}letter or message written — ${soFar()}`;
      case 'failed':
        return `${who}letter or message NOT written (${task.errorCode ?? 'no reason given'})`;
      default:
        return null;
    }
  }
  // Nobody is rung, and nothing is spent.
  if (isPracticeCall(task)) return task.status === 'dialing' ? `${who}practice call` : null;
  switch (task.status) {
    case 'dialing':
      return `${who}calling ${maskedNumber(task.phoneNumber)}${task.simulated ? ' (simulated)' : ''}`;
    case 'completed':
      return `${who}call to ${maskedNumber(task.phoneNumber)} is over (${minutesAndSeconds(task.durationSeconds ?? 0)}) — ${soFar()}`;
    case 'failed':
      return `${who}call to ${maskedNumber(task.phoneNumber)} reached nobody (${task.errorCode ?? 'no reason given'})`;
    default:
      return null;
  }
}

/** Trouble with Claude only the owner of the server can end, in words that say how. */
const LETTERS_ADVICE =
  'Claude did not deliver a letter or message. If this keeps happening: check credit and limits at platform.claude.com → Billing.';

/** The same where it is known what is wrong with the account. */
const CLAUDE_TROUBLE: Record<ClaudeTrouble, string> = {
  key: 'Claude does not accept the key in ANTHROPIC_API_KEY. Create a new one and enter it there: platform.claude.com → API keys (Expires: Never; Scope: a workspace, not Organization).',
  credit:
    'Claude does not answer any more: the credit is used up, or a limit for the month is reached. See platform.claude.com → Billing, and → Spend limits. This goes away with the next letter or call that works.',
  model:
    'Claude does not know the model this server asks for. Is there a line ANTHROPIC_MODEL or ANTHROPIC_LIVE_MODEL in the settings? Take it out. If there is none, that model has been retired, and this server needs its new version.',
};

export interface App {
  fastify: FastifyInstance;
  store: TaskStore;
  engine: CallEngine;
  /** The key the app must present, or null while the server is open. */
  accessKey: string | null;
  webhookSecret: string;
  /** Tells the server its public address once a tunnel is up. */
  setPublicBaseUrl(url: string | null): void;
  /**
   * Brings call answering up to date after a start or a change of address:
   * fetches the calls that were answered while the server was not running,
   * and tells the phone company where this server is now.
   */
  refreshCallAnswering(): Promise<void>;
  /** Finds out at the start whether Claude accepts the key, and says so if it does not. */
  checkClaude(): Promise<void>;
  /** Whether real calls can be placed, and if not, why — on a server that sets this up itself. */
  phoneState(): PhoneState | null;
  /** Finds the number and makes what a call needs at the phone service. */
  setUpPhone(): Promise<PhoneState | null>;
  allowance: Allowance | null;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Keeps the secrets in the phone service's addresses out of the request log. */
function redactUrl(url: string): string {
  return url.replace(/(\/(?:webhooks\/[a-z]+|relay)\/)[^/?#]+/, '$1[secret]');
}

function cleanText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * A moment as the app sends it. At most two years ahead: what belongs to it is
 * kept until then.
 */
function momentOf(value: string | undefined): string | null {
  const time = Date.parse(value ?? '');
  if (!Number.isFinite(time)) return null;
  return new Date(Math.min(time, Date.now() + 730 * 86_400_000)).toISOString();
}

export function buildApp(config: Config, options: AppOptions = {}): App {
  const fastify = Fastify({
    bodyLimit: BODY_LIMIT,
    requestTimeout: REQUEST_WITHIN_MS,
    logger:
      process.env.NODE_ENV === 'test'
        ? false
        : {
            // A line per request would bury the QR code within a minute; what
            // a person needs to know is said in plain sentences (announce).
            // Warnings and errors always show.
            level: config.logRequests ? 'info' : 'warn',
            serializers: {
              req(request: FastifyRequest) {
                return {
                  method: request.method,
                  url: redactUrl(request.url),
                  // Strangers' internet addresses do not belong in a log.
                  ...(config.hosted ? {} : { remoteAddress: request.ip }),
                };
              },
              // An error from the phone service quotes the number it is about.
              ...(config.hosted
                ? {
                    err(error: Error) {
                      return {
                        type: error.name,
                        message: withoutNumbers(describeError(error)),
                        stack: withoutNumbers(error.stack ?? ''),
                      };
                    },
                  }
                : {}),
            },
          },
  });
  const announce = options.announce ?? (() => {});
  // Every refusal leaves in the same shape — { error, code } — because the
  // app turns the code into words in its owner's language. Without this, a
  // request the server cannot read comes back in the framework's own format,
  // and the owner is shown "Bad Request".
  fastify.setErrorHandler((error: FastifyError, request, reply) => {
    const status =
      typeof error.statusCode === 'number' && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'a request failed');
      return reply.code(status).send({ error: 'The server ran into a problem', code: 'internal' });
    }
    return reply
      .code(status)
      .send({ error: error.message, code: status === 413 ? 'too_large' : 'invalid_request' });
  });

  const store = new TaskStore(config.dbPath);
  /** Where a server for everybody keeps its copy, or null if there is none. */
  const copyPath =
    config.hosted && config.dbPath !== ':memory:' ? join(dirname(config.dbPath), COPY_NAME) : null;
  const documentDelayMs = options.documentDelayMs ?? 1_500;
  const pendingDocumentTimers = new Set<NodeJS.Timeout>();

  // Nobody has to invent a secret: both are made up on first start and kept.
  const webhookSecret =
    config.webhookSecret ??
    store.settingOrCreate('webhook_secret', () => randomBytes(24).toString('hex'));
  const accessKey = keyRequired(config)
    ? (config.apiKey ?? store.settingOrCreate('access_key', () => randomBytes(18).toString('base64url')))
    : null;

  /** What is wrong with the account at Claude; undefined until Claude has answered once. */
  let accountTrouble: ClaudeTrouble | null | undefined;
  /**
   * Models Claude does not know. Two are at work, one for letters and one for
   * calls: that the one answers says nothing about the other.
   */
  const unknownModels = new Set<string>();
  /** A letter that was begun before the trouble, and still came, says nothing about now. */
  let troubleSince = 0;
  const claudeTrouble = () => accountTrouble || (unknownModels.size > 0 ? 'model' : accountTrouble);
  const noteClaudeAccount =
    (model: string) =>
    (trouble: ClaudeTrouble | null, asked: number): void => {
      if (trouble) troubleSince = Date.now();
      else if (asked < troubleSince) return;
      const before = claudeTrouble();
      if (trouble === 'model') unknownModels.add(model);
      else accountTrouble = trouble;
      if (trouble === null) unknownModels.delete(model);
      const now = claudeTrouble();
      if (now && now !== before) announce(`! ${CLAUDE_TROUBLE[now]}`);
    };
  const claude: ClaudeSettings | null = config.anthropicApiKey
    ? {
        apiKey: config.anthropicApiKey,
        model: config.anthropicModel,
        onAccount: noteClaudeAccount(config.anthropicModel),
        ...(options.claudeFetch ? { fetch: options.claudeFetch } : {}),
      }
    : null;

  const allowance = config.hosted
    ? new Allowance(store, config, config.hosted, options.now)
    : null;
  /** What goes to the log. On a shared server it must not say who was called. */
  const forLog = (message: string) => (config.hosted ? withoutNumbers(message) : message);
  /** What went wrong at the phone service — in detail only for whoever has the account there. */
  const forUser = (error: unknown) =>
    config.hosted ? 'the phone service did not take the request' : describeError(error);

  const engine = new CallEngine({
    store,
    config,
    claude,
    webhookSecret,
    ...(options.analysisDelaysMs ? { analysisDelaysMs: options.analysisDelaysMs } : {}),
    ...(options.cleanupAgainMs ? { cleanupAgainMs: options.cleanupAgainMs } : {}),
    log: {
      info: (message) => fastify.log.info(forLog(message)),
      warn: (message) => fastify.log.warn(forLog(message)),
      error: (message) => fastify.log.error(forLog(message)),
    },
    onProgress: (task) => tellProgress(task),
    onObjection: (task) => quietly(() => doNotCallAgain(task)),
    onCallOver: (task, seconds) => {
      if (!isPracticeCall(task)) allowance?.callEnded(task, seconds);
    },
  });
  /**
   * For what happens by itself, at a moment nobody waits for: if it cannot be
   * done — the disk is full, say — that is no reason for the server to stop.
   */
  function quietly(work: () => void): void {
    try {
      work();
    } catch (error) {
      fastify.log.error({ err: error }, 'something could not be written down');
    }
  }
  /** What becomes of a call. It goes on whether that can be written down or not. */
  const update: typeof engine.applyUpdate = (...details) => quietly(() => engine.applyUpdate(...details));
  function tellProgress(task: SecretaryTask): void {
    const line = allowance ? sharedProgressLine(task, allowance) : progressLine(task);
    if (line) announce(line);
    adviseOwner(task);
  }
  /** Where to look, when only the owner of the server can end the trouble. */
  function adviseOwner(task: SecretaryTask): void {
    // The first version, a server at home with Retell, shows Retell's words.
    if (task.status !== 'failed' || (!config.hosted && !relay)) return;
    const advice =
      task.errorCode === 'report_failed'
        ? LETTERS_ADVICE
        : service && task.kind === 'call' && ownerAdvice(service, task.errorCode);
    if (advice) announce(`! ${advice}`);
  }
  /** Phones that have been let in since the server started. */
  const greeted = new Set<string>();

  /** The company that places real calls. Null while calls are simulated. */
  const service: PhoneService | null = config.provider === 'mock' ? null : config.provider;
  /** The address the phone company reports to. Only it, and this server, know the secret in it. */
  const eventsUrl = () =>
    engine.publicBaseUrl && service
      ? `${engine.publicBaseUrl}/webhooks/${service}/${webhookSecret}`
      : null;

  let retell: RetellProvider | null = null;
  let mock: MockProvider | null = null;
  /** Telnyx or Twilio: they hold the line, and the conversation takes place here. */
  let line: TelnyxLine | TwilioLine | null = null;
  let relay: RelayCalls | null = null;
  let provider: CallProvider;
  if (options.provider) {
    provider = options.provider;
  } else if (config.retell) {
    retell = new RetellProvider(config.retell, {
      webhookUrl: () => engine.webhookUrl(),
      maxCallMinutes: config.maxCallMinutes,
      fetch: options.retellFetch,
      log: (message) => fastify.log.warn(forLog(message)),
    });
    provider = retell;
  } else if (config.telnyx || config.twilio) {
    const network = options.phoneFetch ? { fetch: options.phoneFetch } : {};
    line = config.telnyx
      ? new TelnyxLine(config.telnyx, network)
      : new TwilioLine(config.twilio!, network);
    relay = new RelayCalls({
      line,
      claude: {
        // Without a key no call is placed at all (`phone`, below).
        apiKey: config.anthropicApiKey ?? '',
        model: config.anthropicLiveModel,
        onAccount: noteClaudeAccount(config.anthropicLiveModel),
        ...(options.claudeFetch ? { fetch: options.claudeFetch } : {}),
      },
      baseUrl: () => engine.publicBaseUrl,
      eventsUrl,
      maxCallMinutes: config.maxCallMinutes,
      update,
      onObjection: (task) => quietly(() => doNotCallAgain(task)),
      rememberLastWords: (taskIds) => store.setSetting(LAST_WORDS_SETTING, taskIds.join(',')),
      // Where whoever was called can read who is behind it.
      about: () => (config.hosted ? new URL(config.publicBaseUrl!).host : null),
      log: (message) => fastify.log.warn(forLog(message)),
      advise: (message) => announce(`! ${forLog(message)}`),
      ...(options.now ? { now: options.now } : {}),
      ...(options.relayTimings ? { timings: options.relayTimings } : {}),
      ...(options.relayAskAgainMs ? { askAgainMs: options.relayAskAgainMs } : {}),
      ...(options.relayReasonAtMostMs ? { reasonAtMostMs: options.relayReasonAtMostMs } : {}),
    });
    provider = relay;
  } else {
    mock = new MockProvider(update, config.mockPace, options.mockTimings);
    provider = mock;
  }
  /**
   * What a call leaves behind, which whoever is called is told in its first
   * sentence: a recording (Retell always makes one), or only its text. A
   * simulated call speaks as a real one would.
   */
  const callRecord: CallRecord =
    relay || (provider.simulated && config.hosted) ? 'written' : 'recorded';
  /** Acts out the calls that are not dialled: all of them while calls are simulated, else practice calls. */
  const actor = mock ?? new MockProvider(update, config.mockPace, options.mockTimings);
  actor.callRecord = callRecord;
  /** Who places this call, and can end it. */
  const carrierOf = (task: SecretaryTask): CallProvider =>
    task.simulated && !provider.simulated ? actor : provider;
  if (retell) {
    engine.useRetell(retell);
    engine.startPolling();
  }
  if (relay) {
    engine.useRelay(relay);
    const door = openRelayDoor(fastify.server, relay, (message) => fastify.log.warn(message));
    fastify.addHook('preClose', async () => door.close());
  }
  // The server is being stopped. Requests under way are waited for, but not
  // for long: whoever is being called is hung up only after them, and no phone
  // is to ring for a conversation that will not take place.
  fastify.addHook('preClose', async () => {
    setTimeout(() => fastify.server.closeAllConnections(), options.lastAnswersMs ?? LAST_ANSWERS_MS).unref();
  });
  // Whoever was on the line when the server stopped may have said last that they
  // do not want to be called again. The same goes for those nobody got to ask about.
  const lastWords = new Set((store.getSetting(LAST_WORDS_SETTING) ?? '').split(',').filter(Boolean));
  for (const task of store.listActiveCalls()) if (!task.simulated) lastWords.add(task.id);
  engine.recoverAfterRestart();
  relay?.resume([...lastWords].flatMap((id) => store.get(id) ?? []));

  /**
   * Real calls: possible once this says so. Null where there is nothing to
   * set up — calls are simulated, or a person has set up Retell by hand.
   */
  let phone: PhoneState | null = null;
  if (service && (relay || (retell && config.hosted))) {
    phone = phoneProblem(service, missingSetting() ?? 'starting');
  }

  /** Goes through the account at the phone company. Null while that is not possible yet. */
  async function lookAtPhone(): Promise<PhoneState | null> {
    const network = options.phoneFetch ? { fetch: options.phoneFetch } : {};
    if (retell && config.retell) {
      const found = await preparePhone(config.retell, store, {
        ...(options.retellFetch ? { fetch: options.retellFetch } : {}),
        ...(config.retell.voiceId ? { voiceId: config.retell.voiceId } : {}),
        say: announce,
      });
      if (found.ready) retell.use(found);
      return found;
    }
    if (line instanceof TelnyxLine) {
      const reports = eventsUrl();
      // A tunnel that has not been opened yet: there is no address to give them.
      if (!reports) return null;
      const found = await prepareTelnyx(config.telnyx!, store, {
        ...network,
        eventsUrl: reports,
        allowedCountryPrefixes: config.allowedCountryPrefixes,
        say: announce,
      });
      if (found.ready) line.use(found);
      return found;
    }
    if (line instanceof TwilioLine) {
      const found = await prepareTwilio(config.twilio!, store, network);
      if (found.ready) line.use(found);
      return found;
    }
    return null;
  }

  /** What a server for everybody has to have before it may call anybody. */
  function missingSetting(): PhoneProblem | null {
    if (!claude) return 'no_checker';
    if (config.hosted && !config.hosted.publisher) return 'no_publisher';
    return null;
  }

  // MARK: - People who do not want to be called

  /** Said on the phone, "never again" holds for everybody who uses this server. */
  function doNotCallAgain(task: SecretaryTask): void {
    if (!task.phoneNumber || store.refusesCalls(task.phoneNumber)) return;
    store.refuseCallsTo(task.phoneNumber, options.now?.());
    const number = config.hosted ? maskedNumber(task.phoneNumber) : task.phoneNumber;
    announce(
      `${number} does not want to be called again. This server no longer calls that number. ` +
        'Should they change their mind: write the number into MAY_CALL_AGAIN.',
    );
  }

  /**
   * Numbers the owner has written into MAY_CALL_AGAIN are taken off the list —
   * once each. The setting is likely to stay where it is, and must not
   * overrule somebody who says "never again" a second time.
   */
  function liftObjections(): void {
    // The owner's own phone may say "never again" to try that out, too. It
    // holds until the server is started the next time.
    for (const number of config.testNumbers) {
      if (store.allowCallsTo(number)) {
        announce(`${config.hosted ? maskedNumber(number) : number} is one of the test numbers and may be called again`);
      }
    }
    const done = new Set((store.getSetting('may_call_again') ?? '').split(',').filter(Boolean));
    for (const number of config.mayCallAgain) {
      if (done.has(number)) continue;
      if (store.allowCallsTo(number)) {
        announce(`${config.hosted ? maskedNumber(number) : number} may be called again`);
      }
    }
    store.setSetting('may_call_again', config.mayCallAgain.join(','));
  }
  liftObjections();

  /**
   * Whoever was called may ask for what is kept about them to be deleted. The
   * owner has no other way to do that: the calls belong to the users, and
   * nobody but them can see them.
   */
  function forgetNumbers(): void {
    for (const number of config.forgetNumbers) {
      const deleted = store.deleteCallsWith(number);
      const shown = config.hosted ? maskedNumber(number) : number;
      announce(
        `${deleted === 1 ? '1 call' : `${deleted} calls`} with ${shown} deleted (FORGET_NUMBERS). ` +
          'You can take the number out of the settings again.',
      );
    }
  }

  /**
   * The same for somebody who uses this server and has written to its owner
   * instead of tapping "Delete all my data" — because they no longer have the
   * phone, say. Only they can tell which one they are: the app shows them the
   * number they go by here.
   */
  function forgetUsers(): void {
    for (const short of config.hosted?.forgetUsers ?? []) {
      const account = store.accountByShortNumber(short);
      if (!account) {
        announce(`! FORGET_USERS: no user of this server goes by ${short}`);
        continue;
      }
      const tasks = store.listAllOf(account);
      for (const task of tasks) engine.forget(task);
      store.wipe(account);
      announce(
        `Everything ${short} had here was deleted (${tasks.length} tasks, name and settings; FORGET_USERS). ` +
          'You can take the number out of the settings again.',
      );
    }
  }

  // MARK: - Documents

  /**
   * Works a letter, message, form or follow-up. Runs in the background after
   * the task is acknowledged, so the app can show it queued and then watch it
   * resolve — the same shape a call has.
   */
  async function runDocumentTask(taskId: string): Promise<void> {
    const task = store.get(taskId);
    if (!task) return;

    // A follow-up is a date, not a piece of writing — no model needed.
    if (task.kind === 'followup') {
      engine.applyUpdate(taskId, scheduleResult(task));
      return;
    }

    // Without a report writer there is nobody to read the letter: say so,
    // rather than calling it done.
    if (!claude) {
      engine.applyUpdate(taskId, unworkedDocumentResult('reports_off'));
      return;
    }
    let tokens = 0;
    try {
      // Can the answer be kept at all? Asked before anybody pays for it.
      store.update(taskId, {});
      const answer = await processDocumentTask(claude, task);
      tokens = answer.tokens;
      if (answer.result) {
        allowance?.letterWritten(tokens);
        engine.applyUpdate(taskId, answer.result);
        return;
      }
    } catch (error) {
      fastify.log.error({ err: error }, 'a letter or message could not be worked on');
    }
    quietly(() => {
      allowance?.letterFailed(task.deviceId, tokens);
      // Left waiting, it would be handed to Claude again at every start.
      engine.applyUpdate(taskId, unworkedDocumentResult('report_failed'));
    });
  }

  function scheduleDocumentTask(taskId: string, delayMs = documentDelayMs): void {
    const timer = setTimeout(() => {
      pendingDocumentTimers.delete(timer);
      runDocumentTask(taskId).catch((error: unknown) => {
        fastify.log.error({ err: error }, 'a letter or message could not be worked on');
      });
    }, delayMs);
    timer.unref();
    pendingDocumentTimers.add(timer);
  }

  // MARK: - Who is asking

  function deviceIdOf(request: FastifyRequest): string | null {
    const value = request.headers['x-device-id'];
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 100) return null;
    return trimmed;
  }

  function presentedKey(request: FastifyRequest): string | null {
    const header = request.headers.authorization;
    if (typeof header !== 'string') return null;
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    return match?.[1]?.trim() || null;
  }

  function refuse(reply: FastifyReply, { status, ...refusal }: Refusal) {
    return reply.code(status).send(refusal);
  }

  /** Where a phone gets its key on a server for everybody: the one door without one. */
  const DEVICES_ROUTE = '/api/devices';
  fastify.decorateRequest('owner', '');

  // A server taken off its disk knows nobody any more. A phone that is told so
  // throws its key away and starts as somebody new, for good: also after the
  // disk is back. So it hears "not now" until there is one.
  const dataLasts = diskAdvice(config) === null;
  const NO_DATA: Refusal = { status: 503, code: 'internal', error: 'This server is without its data right now' };

  // Every /api route needs the access key (when one is required) and a device.
  //
  // Which routes those are is decided by the route that matched, never by the
  // address as it was written: the router reads "/%61pi/tasks" as "/api/tasks",
  // so a check on the written address could simply be walked around.
  fastify.addHook('onRequest', async (request, reply) => {
    const route = request.routeOptions.url ?? '';
    if (!route.startsWith('/api/')) return;
    if (allowance) {
      if (route === DEVICES_ROUTE) return;
      // The key says who is asking — not a header anybody could write.
      const key = presentedKey(request);
      if (!key) {
        return reply.code(401).send({ error: 'This server needs an access key', code: 'key_required' });
      }
      // Also somebody who has been shut out has the right to have it all deleted.
      const deletes = request.method === 'DELETE' && route === '/api/me';
      const account = allowance.recognise(key, { evenIfBlocked: deletes });
      if (isRefusal(account)) {
        return refuse(reply, account.code === 'key_invalid' && !dataLasts ? NO_DATA : account);
      }
      request.owner = account.id;
      return;
    }
    if (accessKey) {
      const key = presentedKey(request);
      if (!key) {
        return reply.code(401).send({ error: 'This server needs an access key', code: 'key_required' });
      }
      if (!safeEqual(key, accessKey)) {
        return reply.code(401).send({ error: 'The access key is not correct', code: 'key_invalid' });
      }
    }
    const deviceId = deviceIdOf(request);
    if (!deviceId) {
      return reply
        .code(400)
        .send({ error: 'Missing or invalid X-Device-Id header', code: 'device_required' });
    }
    request.owner = deviceId;
  });

  function profileFor(deviceId: string): Profile {
    return (
      store.getProfile(deviceId) ?? {
        deviceId,
        name: null,
        language: 'en',
        callLanguage: null,
        answerCalls: false,
        answerCallsReal: false,
        answerNote: null,
        updatedAt: new Date(0).toISOString(),
      }
    );
  }

  function callsLast24Hours(): number {
    return store.countOutboundCallsSince(new Date(Date.now() - 24 * 3_600_000).toISOString());
  }

  // MARK: - Open routes

  // A shared server is not "somebody's MacBook", and its users need not know
  // what its hosting service calls the machine.
  const serverName = config.hosted ? 'Yaver' : computerName();

  function listeningPort(): number {
    const address = fastify.server.address();
    return address && typeof address === 'object' ? address.port : config.port;
  }

  /**
   * What anyone may know: that this is a Yaver server, and what it needs from
   * the app.
   *
   * The app finds servers by itself, so it must be able to tell *its* server
   * from anything else that answers on the network before it sends its key
   * there. It sends a random challenge; a server that holds the key answers
   * with a proof (an HMAC of the challenge), which gives nothing away.
   */
  fastify.get<{ Querystring: { challenge?: string } }>('/health', async (request) => {
    const challenge = request.query.challenge;
    const proof =
      accessKey && typeof challenge === 'string' && challenge.length >= 16 && challenge.length <= 128
        ? createHmac('sha256', accessKey).update(challenge).digest('hex')
        : undefined;
    return {
      ok: true,
      service: 'yaver',
      version: API_VERSION,
      name: serverName,
      provider: provider.name,
      simulated: provider.simulated,
      // `register`: every phone gets a key of its own from this server.
      auth: allowance ? 'register' : accessKey ? 'key' : 'none',
      reports: claude ? 'claude' : 'basic',
      /** Whether real calls are recorded, or only written down: the app says so before the first one. */
      callRecord,
      ...(proof ? { proof } : {}),
    };
  });

  const page = (reply: FastifyReply, html: string) =>
    reply.type('text/html; charset=utf-8').send(html);

  /**
   * What a server for everybody tells the people who use it and the people it
   * phones: who is behind it, and what happens to their data. The app opens
   * these pages in its own language; whoever comes from elsewhere gets the one
   * their browser asks for.
   */
  function legalPages({ publisher, hostingCompany, keepDays, logDays }: HostedConfig): void {
    const hours = config.callingHours;
    const show = (reply: FastifyReply, name: LegalPage, language: Language) =>
      page(
        reply.header('content-language', language),
        legalPage(name, language, {
          publisher,
          hosting: hostingCompany,
          phoneService: service ?? 'simulated',
          letters: claude !== null,
          keepDays,
          logDays,
          countries: config.allowedCountryPrefixes,
          callingHours: hours ? { from: hours.from, to: hours.until } : null,
        }),
      );
    const preferred = (request: FastifyRequest) => browserLanguage(request.headers['accept-language']);

    fastify.get<{ Querystring: { lang?: unknown } }>('/', async (request, reply) => {
      const { lang } = request.query;
      return show(reply, 'home', isLanguage(lang) ? lang : preferred(request));
    });
    for (const name of ['privacy', 'imprint', 'called'] as const) {
      fastify.get(`/${name}`, async (request, reply) =>
        reply.redirect(`/${name}/${preferred(request)}`),
      );
      fastify.get<{ Params: { language: string } }>(`/${name}/:language`, async (request, reply) => {
        const { language } = request.params;
        if (!isLanguage(language)) return reply.redirect(`/${name}/${preferred(request)}`);
        return show(reply, name, language);
      });
    }
  }

  function hasLittleRoom(): boolean {
    try {
      return copyPath !== null && roomAt(dirname(copyPath)) < LITTLE_ROOM;
    } catch {
      return false;
    }
  }

  /** What the owner of a server for everybody has done, and what is still to do. */
  function statusItems(): StatusItem[] {
    const { publisher, hostingCompany, platform } = config.hosted!;
    const hours = config.callingHours;
    const disk = diskAdvice(config);
    const trouble = claudeTrouble();
    const calls = ((): Omit<StatusItem, 'what'> => {
      if (!service || !phone) {
        return {
          ok: null,
          say: 'Simulated: no real call is made. For real ones, this server needs the key of a phone service.',
        };
      }
      if (phone.ready && config.maxCallsPerDay === 0) {
        return {
          ok: false,
          say: 'No real call is placed: MAX_CALLS_PER_DAY is 0. Take that line out of the settings, or write 20.',
        };
      }
      if (phone.ready) {
        const when = hours ? `between ${hours.from}:00 and ${hours.until}:00 there` : 'at any time of day';
        return {
          ok: true,
          say: `Real calls through ${serviceName(service)}, to ${config.allowedCountryPrefixes.join(', ')}, ${when}.`,
        };
      }
      // Those two have a line of their own, further down.
      if (phone.problem === 'no_checker' || phone.problem === 'no_publisher') {
        return { ok: null, say: 'No real calls yet: something else has to be there first, see below.' };
      }
      return {
        ok: phone.problem === 'starting' ? null : false,
        // This page is open to everybody; numbers are for the log.
        say: phoneProblem(service, phone.problem, 'see the log').detail,
      };
    })();
    return [
      { what: 'Phone calls', ...calls },
      ...(service === 'retell' ? [{ what: 'Sound recording', ok: null, say: RETELL_RECORDS }] : []),
      claude
        ? {
            what: 'Claude',
            ok: trouble === undefined ? null : trouble === null,
            say:
              trouble === undefined
                ? 'Has not answered yet. Have a letter written in the app: if this stays here even then, the log says why.'
                : trouble
                  ? CLAUDE_TROUBLE[trouble]
                  : 'Writes letters and reports, and reads each request before a real call.',
          }
        : {
            what: 'Claude',
            ok: false,
            say: 'ANTHROPIC_API_KEY is missing: no letters, no reports and no real calls without it.',
          },
      publisher
        ? { what: 'Your name and address', ok: true, say: 'On the imprint and the privacy page.' }
        : { what: 'Your name and address', ok: false, say: NO_PUBLISHER },
      hostingCompany
        ? { what: 'Hosting company', ok: true, say: 'Named on the privacy page.' }
        : { what: 'Hosting company', ok: false, say: NO_HOSTING_COMPANY },
      ...(platform || hasLittleRoom()
        ? [
            {
              what: 'Data',
              ok: disk === null && !hasLittleRoom(),
              say: disk ?? (hasLittleRoom() ? DISK_ALMOST_FULL : 'On a lasting disk: it survives a restart.'),
            },
          ]
        : []),
      ...(connectionsUnknown ? [{ what: 'Protection against misuse', ok: false, say: NO_ADDRESSES }] : []),
      ...config.idleEntries.map((say) => ({ what: 'Settings', ok: false, say })),
    ];
  }

  if (config.hosted) {
    fastify.get('/status', async (_request, reply) =>
      page(
        reply.header('cache-control', 'no-store'),
        statusPage({ address: new URL(config.publicBaseUrl!).host, items: statusItems() }),
      ),
    );
    legalPages(config.hosted);
  } else {
    fastify.get('/', async (_request, reply) => page(reply, landingPage()));
    fastify.get('/pair', async (_request, reply) => page(reply, pairPage()));
  }

  /** Somebody has been here, and it could not be told from where. */
  let connectionsUnknown = false;
  /** On a server for everybody: the internet connection somebody uses, for counting. */
  function connectionBehind(request: FastifyRequest): string | null {
    if (!config.hosted) return null;
    const { addressHeader } = config.hosted;
    const connection = connectionOf(request.headers, request.socket.remoteAddress, addressHeader);
    if (connection === null && !connectionsUnknown) {
      connectionsUnknown = true;
      announce(`! ${NO_ADDRESSES}`);
    }
    return connection;
  }

  // MARK: - Letting a phone in (a server for everybody)

  if (allowance) {
    // There is nothing to say but "me".
    fastify.post(DEVICES_ROUTE, { bodyLimit: 1024 }, async (request, reply) => {
      const admitted = allowance.admit(connectionBehind(request));
      if (isRefusal(admitted)) return refuse(reply, admitted);
      announce(`${shortNumber(admitted.account.id)} is a new user (${allowance.totals().users} so far)`);
      return reply.code(201).send({ key: admitted.key });
    });
  }

  // MARK: - Session and profile

  fastify.get('/api/session', async (request) => {
    const deviceId = request.owner;
    if (!allowance && !greeted.has(deviceId)) {
      if (greeted.size > 1_000) greeted.clear();
      greeted.add(deviceId);
      announce('An iPhone connected — the app has found this server');
    }
    return {
      ok: true,
      version: API_VERSION,
      provider: provider.name,
      simulated: provider.simulated,
      reports: claude ? 'claude' : 'basic',
      callRecord,
      /** One server for everybody: the app speaks of "Yaver", not of "your server". */
      hosted: allowance !== null,
      /** Whether real calls can be placed right now (a shared server sets itself up). */
      ready: phone?.ready ?? true,
      /** Whether this server can pick up calls for its owner at all. */
      canAnswerCalls: !allowance && (provider.simulated || (retell?.canAnswerCalls ?? false)),
      /** The number to forward unanswered calls to. */
      answerNumber: retell?.canAnswerCalls ? (config.retell?.fromNumber ?? null) : null,
      /** Whether the phone company can reach this server (needed for live transcripts). */
      reachable: engine.publicBaseUrl !== null,
      allowedCountryPrefixes: config.allowedCountryPrefixes,
      /** Said before somebody types a request, not after: from when to when phones may ring… */
      callingHours: provider.simulated ? null : config.callingHours,
      /** …and where they may not just now. */
      closedUntil: closedUntil(),
      maxCallMinutes: config.maxCallMinutes,
      // What all users of a shared server do together is not a user's business.
      maxCallsPerDay: allowance ? 0 : config.maxCallsPerDay,
      callsToday: allowance || provider.simulated ? 0 : callsLast24Hours(),
      /** A number that belongs to nobody: a call to it is acted out, not dialled. */
      practiceNumber: PRACTICE_NUMBER,
      /** What this user has had this month, and may have. */
      ...(allowance
        ? {
            usage: allowance.usage(deviceId),
            keepDays: config.hosted!.keepDays,
            /** What the owner has to be told by whoever writes to them about their data. */
            userNumber: shortNumber(deviceId),
          }
        : {}),
      /** Tasks, and everything else of this owner, can be deleted from the app. */
      canDelete: true,
      /** Other addresses this server answers on; the app keeps them as fallbacks. */
      addresses: [
        ...(engine.publicBaseUrl ? [engine.publicBaseUrl] : []),
        ...(allowance ? [] : lanUrls(listeningPort())),
      ],
      profile: profileFor(deviceId),
    };
  });

  fastify.get('/api/profile', async (request) => profileFor(request.owner));

  fastify.put<{ Body: ProfileBody }>(
    '/api/profile',
    { schema: PROFILE_SCHEMA },
    async (request, reply) => {
      const deviceId = request.owner;
      const current = profileFor(deviceId);
      const body = request.body ?? {};
      const next = {
        deviceId,
        name: body.name === undefined ? current.name : cleanText(body.name),
        language: body.language ?? current.language,
        callLanguage: body.callLanguage === undefined ? current.callLanguage : body.callLanguage,
        answerCalls: body.answerCalls ?? current.answerCalls,
        answerCallsReal: current.answerCallsReal,
        answerNote: body.answerNote === undefined ? current.answerNote : cleanText(body.answerNote),
      };
      // The app asks about the phone service before it switches answering
      // on with real calls; a switch made while calls are simulated is not.
      if (next.answerCalls !== current.answerCalls) {
        next.answerCallsReal = next.answerCalls && !provider.simulated;
      }

      // Callers are answered by the phone company, whether this server is
      // running or not. So what they hear — and whether anyone answers at
      // all — is kept there, and a change goes there before it is saved here:
      // the app must never show something callers do not get.
      const answeringChanged = next.answerCalls !== current.answerCalls;
      const wordingChanged =
        next.name !== current.name ||
        next.language !== current.language ||
        next.callLanguage !== current.callLanguage ||
        next.answerNote !== current.answerNote;
      if (
        answeringChanged &&
        next.answerCalls &&
        // One number is answered for one person, and a shared server has many.
        (allowance || (retell && !retell.canAnswerCalls))
      ) {
        return reply.code(409).send({
          error: 'Answering calls is not set up on this server yet',
          code: 'answering_not_set_up',
        });
      }
      if (retell?.canAnswerCalls && (answeringChanged || (next.answerCalls && wordingChanged))) {
        try {
          if (!next.answerCalls) {
            await retell.setInboundAnswering(false);
          } else if (answeringChanged) {
            await retell.setInboundAnswering(true, {
              eventsUrl: engine.webhookUrl(),
              defaults: buildInboundVariables(next),
            });
          } else {
            await retell.setInboundDefaults(buildInboundVariables(next));
          }
        } catch (error) {
          request.log.error({ err: error }, 'could not change call answering at the provider');
          return reply.code(502).send({
            error: `The phone provider did not accept the change: ${describeError(error)}`,
            code: 'provider_failed',
          });
        }
      }
      const saved = store.saveProfile(next);
      if (answeringChanged) {
        announce(
          next.answerCalls
            ? `Answering calls for ${next.name ?? 'the owner'} is switched on`
            : 'Answering calls is switched off',
        );
        // Just switched on: there may be calls from before. Just switched
        // off: whatever was taken up to now is still collected.
        if (next.answerCalls) void engine.importAnsweredCalls();
        else engine.answeringSwitchedOff();
      }
      return saved;
    },
  );

  // MARK: - Tasks

  const NOT_READY: Refusal = {
    status: 503,
    code: 'not_ready',
    error: 'Calls cannot be placed yet: the phone service is not set up',
  };

  /** Whose requests for a call Claude is reading right now, and how many of each. */
  const beingChecked = new Map<string, number>();
  async function whileChecked<T>(owner: string, check: Promise<T>): Promise<T> {
    beingChecked.set(owner, (beingChecked.get(owner) ?? 0) + 1);
    try {
      return await check;
    } finally {
      const left = (beingChecked.get(owner) ?? 1) - 1;
      if (left > 0) beingChecked.set(owner, left);
      else beingChecked.delete(owner);
    }
  }

  /**
   * Why a call is not placed on a server for everybody, or null if it may be:
   * whether calls can be placed at all, whether there is one left for this
   * user and for the server, and whether it is a call that should be made.
   * Counts as one of the user's tries for today.
   */
  async function refuseSharedCall(
    owner: string,
    number: string,
    connection: string | null,
    request: Pick<SecretaryTask, 'goal' | 'userName' | 'language'>,
  ): Promise<Refusal | null> {
    if (!allowance) return null;
    if (!provider.simulated && (!claude || (phone && !phone.ready))) return NOT_READY;
    const refused = allowance.refuseCall(owner, number, { connection });
    if (refused) return refused;
    // Counted before the check, which costs something too.
    allowance.tries(owner, number, connection);
    if (provider.simulated || !claude) return null;
    const verdict = await whileChecked(owner, screenCall(claude, request));
    if (verdict === 'emergency') {
      return { status: 400, code: 'emergency', error: 'This sounds like an emergency' };
    }
    if (verdict === 'not_allowed') {
      announce(`${shortNumber(owner)} asked for a call that is not made from here`);
      return { status: 400, code: 'request_not_allowed', error: 'This call is not made' };
    }
    if (verdict === 'unavailable' || verdict === 'away') {
      if (verdict === 'away') allowance.tryGivenBack(owner, number, connection);
      announce(
        '! A request could not be checked, so its call was not placed. If this keeps happening: check credit and limits at platform.claude.com → Billing.',
      );
      return { status: 503, code: 'check_failed', error: 'The request could not be checked' };
    }
    return null;
  }

  /** Where no phone may ring at this hour, by the prefix of the numbers there: from when on it may again. */
  function closedUntil(): Record<string, string> {
    const hours = config.callingHours;
    if (!hours || provider.simulated) return {};
    const now = options.now?.() ?? new Date();
    return Object.fromEntries(
      config.allowedCountryPrefixes
        .filter((prefix) => !withinHours(prefix, hours, now))
        .map((prefix) => [prefix, nextWithinHours(prefix, hours, now).toISOString()]),
    );
  }

  /** Why this number is not rung for this name, whoever asks, or null if it may be. */
  function refuseNumber(
    number: string,
    userName: string | null,
  ): (Refusal & { allowed?: string[] }) | null {
    const refusal = refusalFor(
      number,
      config.allowedCountryPrefixes,
      config.blockedPrefixes,
      config.alwaysBlockedPrefixes,
    );
    if (refusal === 'country') {
      return {
        status: 400,
        code: 'destination_not_allowed',
        error: `Destination not allowed. Allowed country prefixes: ${config.allowedCountryPrefixes.join(', ')}`,
        allowed: config.allowedCountryPrefixes,
      };
    }
    if (refusal === 'special') {
      return {
        status: 400,
        code: 'number_not_allowed',
        error:
          'This is a premium-rate, special or emergency number, or one charged as an international call. The server does not dial those.',
      };
    }
    if (provider.simulated) return null;
    if (store.refusesCalls(number)) {
      return {
        status: 400,
        code: 'number_not_allowed',
        error: 'Whoever has this number has asked not to be called by this server again',
      };
    }
    if (relay?.isAsking(number)) {
      // They may have asked for just that a moment ago. It is being looked at.
      return { status: 503, code: 'check_failed', error: 'What was said last at this number is still being looked at' };
    }
    const now = options.now?.() ?? new Date();
    const hours = config.callingHours;
    if (hours && !config.testNumbers.includes(number) && !withinHours(number, hours, now)) {
      return {
        status: 400,
        code: 'outside_hours',
        error: `Calls are placed between ${hours.from}:00 and ${hours.until}:00, by the clock of the place that is called`,
        resetsAt: nextWithinHours(number, hours, now).toISOString(),
      };
    }
    // A real call says at once on whose behalf the AI is calling. Nobody
    // should be rung by an AI for "a client" they cannot name.
    if (!userName) {
      return {
        status: 400,
        code: 'name_required',
        error: 'A real call needs the name of the person it is made for (userName)',
      };
    }
    return null;
  }

  /**
   * Creates any kind of task. Calls go straight to the voice provider;
   * everything else is queued for the document worker.
   */
  async function createTask(
    request: FastifyRequest<{ Body: CreateTaskBody }>,
    reply: FastifyReply,
    defaultKind: TaskKind,
  ) {
    const deviceId = request.owner;
    const body = request.body;
    const kind = body.kind ?? defaultKind;
    const goal = kind === 'reminder' ? body.goal.trim().slice(0, LONGEST_REMINDER) : body.goal.trim();
    const userName = cleanText(body.userName);
    const language = body.language ?? 'de';
    /** Only what is written needs a text to go by. */
    const written = isDocumentKind(kind) && kind !== 'followup';

    /** Rings nobody, so none of the rules for real calls apply. */
    const practice = kind === 'call' && isPracticeNumber(body.phoneNumber ?? null);

    // Spaces are no request: somebody would be rung about nothing.
    if (goal.length < SHORTEST_GOAL) {
      return reply.code(400).send({ error: 'The request is too short', code: 'invalid_request' });
    }

    const full = allowance?.refuseTask(deviceId);
    if (full) return refuse(reply, full);
    const connection = connectionBehind(request);

    if (kind === 'call') {
      const number = body.phoneNumber;
      if (!number) {
        return reply
          .code(400)
          .send({ error: 'A phone call needs a phoneNumber', code: 'number_required' });
      }
      const refused = practice ? allowance?.refusePractice(deviceId) : refuseNumber(number, userName);
      if (refused) return refuse(reply, refused);
      if (practice) {
        allowance?.practiceStarts(deviceId);
      } else if (allowance) {
        const refused =
          (await refuseSharedCall(deviceId, number, connection, { goal, userName, language })) ??
          // Checking took a moment, and another request of the same user may
          // have come in meanwhile. From here on nothing can come between
          // this look and the call being written down.
          allowance.refuseCall(deviceId, number, { triesCounted: true });
        if (refused) return refuse(reply, refused);
      } else if (phone && !phone.ready) {
        return refuse(reply, NOT_READY);
      } else if (
        !provider.simulated &&
        config.maxCallsPerDay > 0 &&
        callsLast24Hours() >= config.maxCallsPerDay
      ) {
        return reply.code(429).send({
          error: `This server places at most ${config.maxCallsPerDay} calls in 24 hours`,
          code: 'limit_reached',
          limit: config.maxCallsPerDay,
        });
      }
    } else if (written) {
      const refused = allowance?.refuseLetter(deviceId, connection);
      if (refused) return refuse(reply, refused);
    }

    const task = newTask({
      deviceId,
      kind,
      goal,
      phoneNumber: kind === 'call' ? (body.phoneNumber ?? null) : null,
      language,
      summaryLanguage: body.summaryLanguage ?? 'en',
      userName,
      status: kind === 'reminder' ? 'scheduled' : 'queued',
      simulated: practice || (kind === 'call' && provider.simulated),
      documentText: written ? cleanText(body.documentText) : null,
      todo: kind === 'reminder' ? goal : null,
      todoWhen: cleanText(body.todoWhen),
      dueAt: kind === 'followup' ? momentOf(body.dueAt) : null,
    });
    store.create(task);
    if (task.kind === 'call' && !practice) allowance?.callStarts(task);
    // Without Claude nobody will work on it, and nothing has to be paid.
    if (written && claude) allowance?.letterTaken(deviceId, connection);

    // A reminder is just a note the app asked us to keep; it is already done.
    if (kind === 'reminder') {
      return reply.code(201).send(task);
    }

    if (isDocumentKind(kind)) {
      scheduleDocumentTask(task.id);
      return reply.code(201).send(task);
    }

    const carrier = carrierOf(task);
    try {
      const { providerCallId } = await carrier.startCall(task);
      // The provider has the call and is dialling. An event may already have
      // moved the task on, so only step forward from `queued`.
      const fresh = store.get(task.id);
      const hungUp = fresh?.errorCode === 'cancelled';
      const updated = store.update(task.id, {
        providerCallId,
        ...(fresh?.status === 'queued' && !task.simulated && !hungUp ? { status: 'dialing' } : {}),
      });
      if (updated && fresh?.status === 'queued' && updated.status === 'dialing') tellProgress(updated);
      // Hung up while the call was still being placed: there was nothing to
      // end then. There is now — and it must not ring on unwatched.
      if (hungUp && updated && CallEngine.isActive(updated)) {
        try {
          await carrier.stopCall?.(updated);
        } catch (error) {
          // The engine asks again while it waits for the call to end.
          request.log.error({ err: error }, 'provider stopCall failed for a call hung up while it was placed');
        }
        engine.finishCancelled(task.id);
        return reply.code(201).send(store.get(task.id) ?? updated);
      }
      return reply.code(201).send(updated);
    } catch (error) {
      // A number that does not exist is told to whoever typed it, and is no
      // trouble of the server's.
      const why = error instanceof NotPlaced ? error.code : 'provider_error';
      if (why !== 'invalid_number') {
        request.log.error({ err: error }, 'provider startCall failed');
        if (allowance) {
          const who = service ? serviceName(service) : 'The phone service';
          announce(`! ${who} did not place a call: ${withoutNumbers(describeError(error))}`);
        }
      }
      // The request failed — but did the call? An event may have named it
      // while the request was still waiting: then it exists, whatever became
      // of the answer. Calling that "failed" would leave a call running that
      // nobody watches, and invite a second one.
      const now = store.get(task.id);
      const hungUp = now?.errorCode === 'cancelled';
      if (now?.providerCallId && CallEngine.isActive(now)) {
        if (hungUp) {
          try {
            await carrier.stopCall?.(now);
          } catch (stopError) {
            // The engine asks again while it waits for the call to end.
            request.log.error({ err: stopError }, 'provider stopCall failed for a call hung up while it was placed');
          }
          engine.finishCancelled(task.id);
        } else if (now.status === 'queued') {
          // It is the call that was asked for: follow it.
          const dialling = store.update(task.id, { status: 'dialing' });
          if (dialling) tellProgress(dialling);
        }
        return reply.code(201).send(store.get(task.id) ?? now);
      }
      // Already over: a short call — busy, a mailbox, a quick answer — can
      // end while the request for it is still waiting. What came of it has
      // been recorded; it is not this failure's to overwrite.
      if (now?.providerCallId) return reply.code(201).send(now);
      if (!practice) allowance?.callNotPlaced(task);
      const updated = store.update(task.id, {
        status: 'failed',
        // Hung up before there was a call: that, not the phone service, is
        // why there is none.
        errorCode: hungUp ? 'cancelled' : why,
        error: hungUp ? 'Ended by the user' : forUser(error),
      });
      if (updated && !hungUp) {
        if (allowance && why !== 'invalid_number') adviseOwner(updated);
        else tellProgress(updated);
      }
      return reply.code(502).send(updated);
    }
  }

  function listTasks(request: FastifyRequest) {
    // Somebody is looking: a good moment to ask the phone company whether it
    // answered a call this server has not heard about. Not waited for — the
    // call shows up in the next list.
    engine.lookForAnsweredCallsSoon();
    return store.listByDevice(request.owner);
  }

  function ownTask(request: FastifyRequest<{ Params: { id: string } }>): SecretaryTask | null {
    const task = store.get(request.params.id);
    return task && task.deviceId === request.owner ? task : null;
  }

  function getTask(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return ownTask(request) ?? reply.code(404).send({ error: 'Not found', code: 'not_found' });
  }

  /** Hangs up a call that is still going on. */
  async function cancelTask(
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) {
    const task = ownTask(request);
    if (!task) return reply.code(404).send({ error: 'Not found', code: 'not_found' });
    if (!CallEngine.isActive(task)) return task;

    try {
      await carrierOf(task).stopCall?.(task);
    } catch (error) {
      request.log.error({ err: error }, 'provider stopCall failed');
      return reply.code(502).send({
        error: `The call could not be ended: ${forUser(error)}`,
        code: 'provider_failed',
      });
    }
    engine.finishCancelled(task.id);
    return store.get(task.id) ?? task;
  }

  fastify.post<{ Body: CreateTaskBody }>(
    '/api/tasks',
    { schema: CREATE_TASK_SCHEMA },
    async (request, reply) => createTask(request, reply, 'call'),
  );
  fastify.get('/api/tasks', async (request) => listTasks(request));
  fastify.get<{ Params: { id: string } }>('/api/tasks/:id', async (request, reply) =>
    getTask(request, reply),
  );
  fastify.post<{ Params: { id: string } }>('/api/tasks/:id/cancel', async (request, reply) =>
    cancelTask(request, reply),
  );

  // MARK: - Deleting

  const STILL_RUNNING = {
    error: 'A call is still going on: end it first',
    code: 'call_running',
  };

  /** Deleting needs a little room, too. On a full disk, the copy makes way for it. */
  function makingRoom(work: () => void): void {
    try {
      work();
    } catch (error) {
      if (!isDiskFull(error) || !copyPath) throw error;
      rmSync(copyPath, { force: true });
      work();
    }
  }

  /** One task: what was asked for, what was said, the report. For good. */
  fastify.delete<{ Params: { id: string } }>('/api/tasks/:id', async (request, reply) => {
    const task = ownTask(request);
    if (!task) return reply.code(404).send({ error: 'Not found', code: 'not_found' });
    if (CallEngine.isActive(task)) return reply.code(409).send(STILL_RUNNING);
    engine.forget(task);
    makingRoom(() => store.deleteTask(task.id));
    return reply.code(204).send();
  });

  /** Everything this owner has here: tasks, conversations, reports, name, settings. */
  fastify.delete('/api/me', async (request, reply) => {
    const owner = request.owner;
    // Also while Claude is still reading the request for one: it would be placed after this.
    if (store.countActiveCalls(owner) > 0 || beingChecked.has(owner)) {
      return reply.code(409).send(STILL_RUNNING);
    }
    // On a server of one's own, the phone company may answer in the owner's
    // name. That goes first: if it cannot be ended now, nothing has been
    // deleted yet, and it can be tried again.
    const answering = store.inboundOwner();
    if (retell?.canAnswerCalls && answering?.deviceId === owner) {
      try {
        if (answering.answerCalls) await retell.setInboundAnswering(false);
        await retell.setInboundDefaults(buildInboundVariables(undefined));
      } catch (error) {
        request.log.error({ err: error }, 'could not take the owner off call answering');
        // Switched off long ago: then nobody hears the name that is left there.
        if (answering.answerCalls) {
          return reply.code(502).send({
            error: `The phone provider did not accept the change: ${describeError(error)}`,
            code: 'provider_failed',
          });
        }
      }
    }
    const tasks = store.listAllOf(owner);
    if (tasks.some((task) => CallEngine.isActive(task))) return reply.code(409).send(STILL_RUNNING);
    for (const task of tasks) engine.forget(task);
    makingRoom(() => store.wipe(owner, { stays: allowance?.isBlocked(owner) ?? false }));
    announce(
      allowance
        ? `${shortNumber(owner)} deleted everything they had here`
        : 'An iPhone deleted its tasks and its name from this server',
    );
    return reply.code(204).send();
  });

  // The call-only routes the first version of the app shipped with.
  fastify.post<{ Body: CreateTaskBody }>(
    '/api/calls',
    { schema: CREATE_CALL_SCHEMA },
    async (request, reply) => createTask(request, reply, 'call'),
  );
  fastify.get('/api/calls', async (request) => listTasks(request));
  fastify.get<{ Params: { id: string } }>('/api/calls/:id', async (request, reply) =>
    getTask(request, reply),
  );

  /**
   * Simulator only: plays an incoming call that the secretary answers, so the
   * "answer my calls" side of the app can be seen without a phone number.
   */
  fastify.post<{ Body: { language?: Language } | null }>(
    '/api/dev/incoming',
    { schema: INCOMING_SCHEMA },
    async (request, reply) => {
      if (!mock || allowance) {
        return reply
          .code(409)
          .send({ error: 'Only available while calls are simulated', code: 'not_simulated' });
      }
      const deviceId = request.owner;
      const profile = profileFor(deviceId);
      const requested = request.body?.language;
      // A caller who speaks another language than the owner reads is the
      // interesting case: it is the one the translation is for.
      const callerLanguage: Language = isLanguage(requested)
        ? requested
        : (profile.callLanguage ?? (profile.language === 'de' ? 'tr' : 'de'));
      const task = newTask({
        deviceId,
        kind: 'call',
        direction: 'inbound',
        goal: '',
        phoneNumber: '+49301234567',
        language: callerLanguage,
        summaryLanguage: profile.language,
        userName: profile.name,
        status: 'in_progress',
        simulated: true,
        providerCallId: `mock_in_${randomBytes(6).toString('hex')}`,
      });
      store.create(task);
      const line = progressLine(task);
      if (line) announce(line);
      mock.playInbound(task, callerLanguage);
      return reply.code(201).send(task);
    },
  );

  // MARK: - Webhooks from the voice provider

  /**
   * An encapsulated scope: only here is a body left as it came, because a
   * signature is about its exact bytes. Nothing in it is looked at before it
   * is sure who has sent it.
   */
  void fastify.register(async (scope) => {
    for (const type of ['application/json', 'application/x-www-form-urlencoded']) {
      scope.addContentTypeParser(type, { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
    }
    const bytesOf = (request: FastifyRequest) =>
      Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);

    /** Retell signs what it sends. Then its address may do without the secret, on a server of one's own. */
    const signatures = config.provider === 'retell' && config.retell?.verifySignature === true;

    // Somebody who does not know the secret in the address is turned away
    // before anything they send is read: it could be megabytes, again and again.
    scope.addHook('onRequest', async (request, reply) => {
      const { token } = request.params as { token?: string };
      const known =
        token === undefined
          ? signatures && typeof request.headers['x-retell-signature'] === 'string'
          : safeEqual(token, webhookSecret);
      if (known) return;
      noteRefusal('the secret in its address is not this server’s');
      return reply.code(401).send({ error: 'Webhook not authorised' });
    });

    // Said once a minute at most: a refused delivery means live transcripts
    // and answered calls are not arriving, and the owner has to be able to
    // see why — but a stranger knocking must not fill the window.
    let lastRefusalNote = 0;
    function noteRefusal(reason: string): void {
      const now = Date.now();
      if (now - lastRefusalNote < 60_000) return;
      lastRefusalNote = now;
      announce(`A message from the phone service was refused: ${reason}.`);
    }

    // What Telnyx and Twilio report: picked up, or over, and why. The secret
    // in the address keeps strangers out, the signature whoever has come to
    // know the address.
    if (line && relay) {
      const [phoneLine, calls] = [line, relay];
      scope.post(
        `/webhooks/${phoneLine.name}/:token`,
        { bodyLimit: REPORT_LIMIT },
        async (request, reply) => {
          const report = phoneLine.read({
            // As the company was given it: its signature covers the address.
            url: `${engine.publicBaseUrl ?? ''}${request.raw.url ?? ''}`,
            headers: request.headers,
            body: bytesOf(request),
          });
          if (report === 'not_authentic') {
            noteRefusal(wrongSignature(phoneLine.name));
            return reply.code(401).send({ error: 'Webhook not authorised' });
          }
          if (report) calls.event(report.callId, report.taskId, report.event);
          return reply.code(204).send();
        },
      );
      return;
    }

    // Retell, and the simulator. A server that calls through somebody else
    // has no such door: what comes in here is not signed there.
    const parseJson = scope.getDefaultJsonParser('error', 'error');
    const readJson = (request: FastifyRequest) =>
      new Promise<RetellWebhookBody>((resolve, reject) =>
        parseJson(request, bytesOf(request).toString('utf8'), (error, body) =>
          error ? reject(error) : resolve(body as RetellWebhookBody),
        ),
      );

    async function receive(request: FastifyRequest, reply: FastifyReply) {
      const signed =
        !signatures ||
        verifyRetellSignature(
          bytesOf(request),
          config.retell!.webhookKey,
          request.headers['x-retell-signature'],
        );
      if (!signed) {
        noteRefusal(wrongSignature('retell'));
        return reply.code(401).send({ error: 'Webhook not authorised' });
      }
      // Answer at once: the provider waits ten seconds at most, and the slow
      // part (writing the report) runs in the background.
      return engine.handleWebhook(await readJson(request));
    }

    const large = { bodyLimit: RETELL_BODY_LIMIT };
    scope.post('/webhooks/retell/:token', large, receive);
    if (!config.hosted) scope.post('/webhooks/retell', large, receive);
  });

  /** Deletes what has been here long enough: at every start, and a few times a day. */
  function tidyUp(): void {
    quietly(() =>
      makingRoom(() => {
        if (!allowance) {
          store.forgetTheOld();
          return;
        }
        const deleted = allowance.cleanUp();
        if (deleted > 0) announce(`${deleted} old tasks were deleted (kept for ${config.hosted!.keepDays} days)`);
      }),
    );
    if (!copyPath) return;
    try {
      store.writeCopy(copyPath);
    } catch (error) {
      announce(`! No copy of the data could be written (${describeError(error)}). Is the disk full?`);
    }
    if (hasLittleRoom()) announce(`! ${DISK_ALMOST_FULL}`);
  }
  const tidying = setInterval(tidyUp, 6 * 3_600_000);
  tidying.unref();
  const forgetting = setInterval(() => allowance?.forgetYesterday(), 60_000);
  forgetting.unref();

  /** Whoever allows calls to a country also promises to let its people sleep. */
  function warnAboutUnknownClocks(): void {
    if (!service || !config.callingHours) return;
    const unknown = config.allowedCountryPrefixes.filter((prefix) => zonesOf(prefix).length === 0);
    if (unknown.length === 0) return;
    announce(
      `! This server does not know what time it is in ${unknown.join(', ')}: CALLING_HOURS does not hold there, and somebody may be rung at night.`,
    );
  }

  // Document tasks whose timer was lost in a restart would stay queued forever.
  fastify.addHook('onReady', async () => {
    // First: what is deleted here must not be in the copy that follows.
    for (const forget of [forgetNumbers, forgetUsers]) quietly(() => makingRoom(forget));
    tidyUp();
    warnAboutUnknownClocks();
    for (const entry of config.idleEntries) announce(`! ${entry}`);
    for (const deviceTask of store.listQueuedDocuments()) {
      scheduleDocumentTask(deviceTask.id, 0);
    }
  });

  fastify.addHook('onClose', async () => {
    clearInterval(tidying);
    clearInterval(forgetting);
    actor.stop();
    engine.stop();
    for (const timer of pendingDocumentTimers) clearTimeout(timer);
    pendingDocumentTimers.clear();
    await relay?.shutDown();
    store.close();
  });

  // Conversations and letters are nobody's to keep on the way.
  fastify.addHook('onSend', async (request, reply) => {
    if (request.routeOptions.url?.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  return {
    fastify,
    store,
    engine,
    accessKey,
    webhookSecret,
    allowance,
    phoneState: () => phone,
    async checkClaude() {
      if (!claude) return;
      await lookAtAccount(claude);
      const model = config.anthropicLiveModel;
      if (relay) await lookAtAccount({ ...claude, model, onAccount: noteClaudeAccount(model) });
    },
    async setUpPhone() {
      if (!phone || (!phone.ready && waitsForSetting(phone.problem))) return phone;
      const found = await lookAtPhone();
      // Once it has worked, one failed look changes nothing.
      if (found?.ready || (found && !phone.ready)) phone = found;
      return phone;
    },
    setPublicBaseUrl(url) {
      engine.publicBaseUrl = url;
    },
    async refreshCallAnswering() {
      const owner = store.inboundOwner();
      if (!retell?.canAnswerCalls || !owner?.answerCalls) return;
      if (!owner.answerCallsReal) {
        // Switched on while calls were only simulated: the owner was never
        // asked whether real callers may go to the phone service. So it goes
        // off, and switching it on again in the app asks.
        store.saveProfile({ ...owner, answerCalls: false, answerCallsReal: false });
        await retell.setInboundAnswering(false).catch(() => {});
        announce(
          'Answering calls was switched on while calls were simulated. To have real calls answered, switch "Answer my calls" on again in the app.',
        );
        return;
      }
      // First of all, whatever was answered while this server was not running.
      void engine.importAnsweredCalls();
      await retell.setInboundAnswering(true, {
        eventsUrl: engine.webhookUrl(),
        defaults: buildInboundVariables(owner),
      });
    },
  };
}
