import { DEFAULT_BLOCKED_PREFIXES, asPrefix } from './destinations.js';
import type { Language } from './types.js';

export interface RetellConfig {
  apiKey: string;
  /**
   * The key Retell signs webhooks with. Normally the same as `apiKey`; a
   * workspace with several keys signs with the one marked for webhooks.
   */
  webhookKey: string;
  fromNumber: string;
  /** Default agent, used when no per-language agent is configured. */
  agentId: string;
  /** Optional per-language agent overrides. */
  agentIds: Partial<Record<Language, string>>;
  /** The agent that answers calls for the owner, if answering is set up. */
  inboundAgentId: string | null;
  /** The voice to speak with, for a server that makes its own agent. Null: one is chosen. */
  voiceId: string | null;
  /** Check the signature Retell puts on every webhook. Leave on. */
  verifySignature: boolean;
  /**
   * Send the per-call settings (language, webhook address, live transcript,
   * time limit) with each call. Off means the agent's dashboard settings apply.
   */
  sendOverrides: boolean;
  /** Delete the call — recording included — at Retell once the report is saved. */
  deleteAfterCall: boolean;
}

/**
 * One server for everybody who uses the app, run by the person who publishes
 * it (HOSTED=true). Users then set up nothing: the app brings the address
 * along and gets a key of its own. The people who use such a server are
 * strangers to its owner, who pays for their calls and answers for their
 * data — so it has limits a server at home does not need.
 *
 * Every number here is a ceiling, and 0 means "none": 0 minutes stops all calls.
 */
export interface HostedConfig {
  /** Conversations one user can have held for them in a calendar month. */
  callsPerUser: number;
  /** Letters, messages and forms one user can have written in a calendar month. */
  lettersPerUser: number;
  /** Talking time of all users together in a calendar month — the ceiling of the phone bill. */
  minutesPerMonth: number;
  /** Letters, messages and forms of all users together in a calendar month. */
  lettersPerMonth: number;
  /** How many new phones are let in per day. */
  newUsersPerDay: number;
  /** After how many days a finished task is deleted. */
  keepDays: number;
  /** Users the owner has shut out, by the short number the log shows for them. */
  blockedUsers: string[];
  /**
   * The header in which the hosting service says who is asking. Only one the
   * service writes itself is of use: anything else, a caller can make up.
   */
  addressHeader: string | null;
}

export interface Config {
  port: number;
  host: string;
  dbPath: string;
  provider: 'mock' | 'retell';
  /**
   * The access key the app must send. Null means "make one up on first start
   * and keep it in the database" — nobody has to invent a secret.
   */
  apiKey: string | null;
  /** `auto`: a key is needed as soon as anything real or paid for is switched on. */
  requireKey: 'auto' | 'always' | 'never';
  /** Second factor in the webhook address. Null: generated and kept, like the key. */
  webhookSecret: string | null;
  /** Where this server can be reached from the internet, e.g. https://x.example.com */
  publicBaseUrl: string | null;
  /** Set when this is one server for everybody; null for a server of one's own. */
  hosted: HostedConfig | null;
  /** Destinations the backend is willing to dial, by E.164 prefix. */
  allowedCountryPrefixes: string[];
  /** Numbers refused although their country is allowed: premium rate and the like. */
  blockedPrefixes: string[];
  /** Ranges the owner refuses in addition (BLOCKED_NUMBER_PREFIXES). */
  alwaysBlockedPrefixes: string[];
  /** Real outbound calls allowed per rolling 24 hours. 0 switches the cap off. */
  maxCallsPerDay: number;
  /** Hard time limit for one call. */
  maxCallMinutes: number;
  retell: RetellConfig | null;
  anthropicApiKey: string | null;
  anthropicModel: string;
  /** Speed of the simulated call: 1 is real time, 0.1 is ten times faster. */
  mockPace: number;
  /** Announce the server on the local network so the app can find it. */
  advertise: boolean;
  /** Open a public tunnel on start (needs `cloudflared`). */
  tunnel: boolean;
  /**
   * Print a line for every request. Off by default: the server's window is
   * read by a person, and the app asks about once a second during a call.
   */
  logRequests: boolean;
}

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(value.trim().toLowerCase());
}

function positiveNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * An access key the owner chose themselves. Anyone can ask the server to
 * prove it holds the key (that is how the app tells its own server from a
 * stranger's), and a proof can be tested against guesses at leisure — so a
 * short or guessable key is no key. The one the server makes up is 24 random
 * characters; a chosen one has to be in that league.
 */
function chosenKey(value: string | undefined): string | null {
  const key = value?.trim();
  if (!key) return null;
  if (key.length < 20) {
    throw new Error(
      'API_KEY is too short to be safe: it needs at least 20 characters. ' +
        'Easiest is to remove it — the server then makes up a strong key itself, keeps it, and shows it when it starts.',
    );
  }
  return key;
}

function cleanUrl(value: string | undefined): string | null {
  const trimmed = value?.trim().replace(/\/+$/, '');
  return trimmed ? trimmed : null;
}

/**
 * A key somebody was asked for in a form. A hosting service may insist on a
 * value in every field, so a dash stands for "I have none yet".
 */
function secret(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return !trimmed || /^(-+|none|leer|yok)$/i.test(trimmed) ? null : trimmed;
}

/** The numbers of a shared server, all of them ceilings. */
function loadHosted(env: NodeJS.ProcessEnv): HostedConfig {
  const whole = (value: string | undefined, fallback: number) =>
    Math.floor(positiveNumber(value, fallback));
  return {
    callsPerUser: whole(env.USER_CALLS_PER_MONTH, 10),
    lettersPerUser: whole(env.USER_LETTERS_PER_MONTH, 20),
    minutesPerMonth: whole(env.TOTAL_MINUTES_PER_MONTH, 200),
    lettersPerMonth: whole(env.TOTAL_LETTERS_PER_MONTH, 300),
    newUsersPerDay: whole(env.NEW_USERS_PER_DAY, 200),
    keepDays: Math.max(1, whole(env.KEEP_DAYS, 90)),
    blockedUsers: (env.BLOCKED_USERS ?? '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => /^[0-9a-f]{8}$/.test(entry)),
    // Everything that reaches a service on Render passes Cloudflare first,
    // which writes the visitor's address into this header itself. The usual
    // X-Forwarded-For is only added to there, so a caller can start it off
    // with an address of their choosing.
    addressHeader:
      env.CLIENT_ADDRESS_HEADER?.trim().toLowerCase() || (env.RENDER ? 'cf-connecting-ip' : null),
  };
}

/** A shared server the app can rely on: always at the same, encrypted address. */
function checkHosted(env: NodeJS.ProcessEnv, publicBaseUrl: string | null): void {
  if (flag(env.TUNNEL, false)) {
    throw new Error(
      'HOSTED=true does not go together with TUNNEL: a tunnel has a new address every time, and the app always looks for the server at the same one.',
    );
  }
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(publicBaseUrl ?? '');
  if (!publicBaseUrl || !(publicBaseUrl.startsWith('https://') || local)) {
    throw new Error(
      'HOSTED=true needs the address of this server on the internet, starting with https:// — set PUBLIC_BASE_URL, for example PUBLIC_BASE_URL=https://yaver.example.com',
    );
  }
  if (!flag(env.RETELL_VERIFY_SIGNATURE, true)) {
    throw new Error(
      'HOSTED=true does not go together with RETELL_VERIFY_SIGNATURE=false: on a server for everybody, only the phone service itself may report on calls.',
    );
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const hosted = flag(env.HOSTED, false) ? loadHosted(env) : null;
  const publicBaseUrl =
    cleanUrl(env.PUBLIC_BASE_URL) ??
    // Render tells a service its own address, so nobody has to type it.
    (hosted ? cleanUrl(env.RENDER_EXTERNAL_URL) : null);
  if (hosted) checkHosted(env, publicBaseUrl);

  // On a shared server the key alone switches real calls on; the rest — the
  // voice agent, the number — it finds or makes itself (see phone-setup.ts).
  const provider =
    env.CALL_PROVIDER === 'retell' ||
    (hosted && env.CALL_PROVIDER !== 'mock' && secret(env.RETELL_API_KEY))
      ? 'retell'
      : 'mock';

  let retell: RetellConfig | null = null;
  if (provider === 'retell') {
    const apiKey = secret(env.RETELL_API_KEY);
    const fromNumber = secret(env.RETELL_FROM_NUMBER) ?? '';
    const agentId = secret(env.RETELL_AGENT_ID) ?? '';
    if (hosted && !apiKey) {
      throw new Error(
        'CALL_PROVIDER=retell needs the key of your Retell account in RETELL_API_KEY. Without a key, remove CALL_PROVIDER: calls are then simulated.',
      );
    }
    if (!apiKey || (!hosted && (!fromNumber || !agentId))) {
      throw new Error(
        'CALL_PROVIDER=retell requires RETELL_API_KEY, RETELL_FROM_NUMBER and RETELL_AGENT_ID',
      );
    }
    retell = {
      apiKey,
      webhookKey: env.RETELL_WEBHOOK_KEY?.trim() || apiKey,
      fromNumber,
      agentId,
      agentIds: {
        de: env.RETELL_AGENT_ID_DE?.trim() || undefined,
        en: env.RETELL_AGENT_ID_EN?.trim() || undefined,
        tr: env.RETELL_AGENT_ID_TR?.trim() || undefined,
      },
      voiceId: env.RETELL_VOICE_ID?.trim() || null,
      // One number can only be answered for one person, so a server for
      // everybody answers for nobody.
      inboundAgentId: hosted ? null : env.RETELL_INBOUND_AGENT_ID?.trim() || null,
      verifySignature: flag(env.RETELL_VERIFY_SIGNATURE, true),
      sendOverrides: flag(env.RETELL_SEND_OVERRIDES, true),
      // Strangers' conversations do not stay with the phone service.
      deleteAfterCall: hosted !== null || flag(env.RETELL_DELETE_AFTER_CALL, true),
    };
  }

  const requireKey =
    env.REQUIRE_KEY === 'always' || env.REQUIRE_KEY === 'never' ? env.REQUIRE_KEY : 'auto';

  return {
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '0.0.0.0',
    dbPath: env.DB_PATH ?? './data/calls.db',
    provider,
    apiKey: chosenKey(env.API_KEY),
    requireKey,
    webhookSecret: env.WEBHOOK_SECRET?.trim() || null,
    publicBaseUrl,
    hosted,
    allowedCountryPrefixes: (env.ALLOWED_COUNTRY_PREFIXES ?? '+49,+90,+44,+1')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean),
    // The built-in list stays whatever is set: a list copied half would
    // otherwise unblock the emergency numbers without anyone noticing.
    blockedPrefixes: DEFAULT_BLOCKED_PREFIXES,
    // What the owner refuses on top of it — always, whatever else is allowed.
    alwaysBlockedPrefixes: (env.BLOCKED_NUMBER_PREFIXES ?? '')
      .split(',')
      .map(asPrefix)
      .filter((prefix): prefix is string => prefix !== null),
    maxCallsPerDay: Math.floor(positiveNumber(env.MAX_CALLS_PER_DAY, 20)),
    maxCallMinutes: Math.min(120, Math.max(1, positiveNumber(env.MAX_CALL_MINUTES, 10))),
    retell,
    anthropicApiKey: secret(env.ANTHROPIC_API_KEY),
    anthropicModel: env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-5',
    mockPace: positiveNumber(env.MOCK_PACE, 1),
    // Nobody looks for a server for everybody on their own Wi-Fi.
    advertise: hosted ? false : flag(env.ADVERTISE, true),
    tunnel: flag(env.TUNNEL, false),
    logRequests: flag(env.LOG_REQUESTS, false),
  };
}

/**
 * Whether the app has to present the access key. With `auto`, a server that
 * only simulates calls and writes nothing with a paid model stays open, so a
 * first try on the home network needs no setup at all; the moment real calls,
 * a paid model or a public address are involved, the key is required.
 */
export function keyRequired(config: Config): boolean {
  // A shared server has no key that opens it: every phone gets its own.
  if (config.hosted) return false;
  if (config.requireKey === 'always') return true;
  if (config.requireKey === 'never') return false;
  return (
    config.provider === 'retell' ||
    config.anthropicApiKey !== null ||
    config.publicBaseUrl !== null ||
    config.tunnel
  );
}
