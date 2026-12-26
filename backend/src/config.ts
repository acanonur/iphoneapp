import type { CallingHours } from './clock.js';
import { DEFAULT_BLOCKED_PREFIXES, asPrefix } from './destinations.js';
import type { PhoneService } from './phone-state.js';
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

/** The voice per language, in the phone service's own names. Without one, a good one is used. */
export type Voices = Partial<Record<Language, string>>;

export interface TelnyxConfig {
  apiKey: string;
  /** Shows which reports really come from Telnyx. */
  publicKey: string;
  /** Voice application and number. Empty: found or made by the server (providers/telnyx.ts). */
  connectionId: string;
  fromNumber: string;
  voices: Voices;
}

export interface TwilioConfig {
  accountSid: string;
  /** Opens the account, and shows which reports really come from Twilio. */
  authToken: string;
  /** Empty: the number of the account. */
  fromNumber: string;
  voices: Voices;
}

/** Who answers for a server for everybody: printed on its imprint and privacy page. */
export interface Publisher {
  name: string;
  /** Lines separated by commas. */
  address: string;
  email: string;
  /** Further lines for the imprint: "Phone: …", "VAT ID: …". */
  more: string[];
  /** Contact of the data protection officer, one line; null: none named. */
  privacyOfficer: string | null;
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
  /** Users whose data is deleted at every start (FORGET_USERS), by the same short number. */
  forgetUsers: string[];
  /** Null while name, address or e-mail are missing. */
  publisher: Publisher | null;
  /** The hosting company, as the privacy page names it: "Name, place". */
  hostingCompany: string | null;
  /** For how many days the hosting company keeps this server's log; null: not known. */
  logDays: number | null;
  /** The hosting service, if this server can tell which one it runs at. */
  platform: 'Sliplane' | 'Render' | null;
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
  provider: 'mock' | PhoneService;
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
  /** Numbers that asked not to be called, and have changed their mind (MAY_CALL_AGAIN). */
  mayCallAgain: string[];
  /** Numbers whose calls are deleted at every start (FORGET_NUMBERS). */
  forgetNumbers: string[];
  /**
   * The owner's own phones, for trying things out (TEST_NUMBERS): they may be
   * rung at any hour and as often as it takes.
   */
  testNumbers: string[];
  /** What is written into those lists and does nothing, in words for the owner. */
  idleEntries: string[];
  /** Real outbound calls allowed per rolling 24 hours. 0 switches the cap off. */
  maxCallsPerDay: number;
  /** Hard time limit for one call. */
  maxCallMinutes: number;
  /** When phones may ring, by the clock of the place that is called. Null: at any time. */
  callingHours: CallingHours | null;
  retell: RetellConfig | null;
  telnyx: TelnyxConfig | null;
  twilio: TwilioConfig | null;
  anthropicApiKey: string | null;
  /** Writes reports, letters, messages and forms, and checks requests. */
  anthropicModel: string;
  /** Holds the conversation where the phone service leaves that to this server. */
  anthropicLiveModel: string;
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

/**
 * The key of a service. What came along when it was copied — a line break,
 * one half of a pair of quotation marks, a character nobody sees — is not part
 * of it: with it, not even a question could be sent.
 */
function serviceKey(value: string | undefined): string | null {
  return secret(secret(value)?.replace(/[^\w.~+/=-]/g, ''));
}

/** What stands between the entries of a list. */
const LIST = /[,;\n]/;

/** "a | b" → ["a", "b"]. */
function parts(value: string | undefined, separator: string | RegExp): string[] {
  return (value ?? '')
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * The settings without the quotation marks somebody has put around a value. A
 * file loses them when it is read; the form of a hosting service keeps them,
 * and a key in quotation marks opens nothing.
 */
function unquoted(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => [name, value?.replace(/^\s*["'“„](.*)["'”“]\s*$/s, '$1')]),
  );
}

/**
 * A number, or the beginning of one, however somebody writes it. Null for
 * "030 …": without its country code a number belongs nowhere, and no country
 * code begins with 0. Null as well for more than 15 digits, which no number
 * has: those are two, with nothing between them.
 */
function numberIn(written: string): string | null {
  const number = asPrefix(written);
  return !number || number.startsWith('+0') || number.length > 16 ? null : number;
}

function numbers(value: string | undefined): string[] {
  return parts(value, LIST)
    .map(numberIn)
    .filter((number): number is string => number !== null);
}

/** The short number a user goes by in the log and in the app. */
const USER_NUMBER = /^[0-9a-f]{8}$/i;

/**
 * What stands in a list and does nothing there, in words for the owner: they
 * have to hear of it, or they believe that somebody is not called any more.
 */
function idleEntries(env: NodeJS.ProcessEnv): string[] {
  const idle = (name: string, understood: (entry: string) => boolean) =>
    parts(env[name], LIST).some((entry) => secret(entry) !== null && !understood(entry));
  return [
    ...['BLOCKED_NUMBER_PREFIXES', 'MAY_CALL_AGAIN', 'FORGET_NUMBERS', 'TEST_NUMBERS', 'TELNYX_FROM_NUMBER', 'TWILIO_FROM_NUMBER']
      .filter((name) => idle(name, (entry) => numberIn(entry) !== null))
      .map(
        (name) =>
          `${name}: a number there cannot be read, so it does nothing. Write +49 for Germany in place of the first 0, for example +493012345678.${
            // The server calls from one number only.
            name.endsWith('_FROM_NUMBER') ? '' : ' Several numbers: with commas between them.'
          }`,
      ),
    ...['BLOCKED_USERS', 'FORGET_USERS']
      .filter((name) => idle(name, (entry) => USER_NUMBER.test(entry)))
      .map(
        (name) =>
          `${name}: an entry there is no user number, so it does nothing. A user number has eight letters and digits, for example 2e6421c4. Several: with commas between them.`,
      ),
  ];
}

/** The countries that may be called. A list that says nothing would refuse every call. */
function loadCountries(value: string | undefined, otherwise: string): string[] {
  const written = parts(secret(value) ?? otherwise, LIST);
  const read = written.map(numberIn);
  if (read.length === 0 || read.includes(null)) {
    throw new Error(
      `ALLOWED_COUNTRY_PREFIXES=${value} cannot be read. Write country codes with commas between them, for example ALLOWED_COUNTRY_PREFIXES=+49,+90`,
    );
  }
  return read as string[];
}

function loadPublisher(env: NodeJS.ProcessEnv): Publisher | null {
  const name = secret(env.PUBLISHER_NAME);
  const address = secret(env.PUBLISHER_ADDRESS);
  const email = secret(env.PUBLISHER_EMAIL);
  // Half an imprint is none: nobody could write to "Berlin".
  if (!name || !address || !email) return null;
  return {
    name,
    address,
    email,
    more: parts(secret(env.PUBLISHER_MORE) ?? '', '|'),
    privacyOfficer: secret(env.PRIVACY_OFFICER),
  };
}

/**
 * "8-21": from eight in the morning until nine in the evening. On a server for
 * everybody that is the rule; at home, whoever has a call placed looks at the
 * clock themselves.
 */
function loadCallingHours(value: string | undefined, hosted: boolean): CallingHours | null {
  const written = value?.trim().toLowerCase();
  // A dash is what somebody writes who has nothing to write there yet.
  if (!written || /^-+$/.test(written)) return hosted ? { from: 8, until: 21 } : null;
  if (['none', 'off', 'always', '0-24'].includes(written)) return null;
  const match = /^(\d{1,2})(?::00)?\s*[-–]\s*(\d{1,2})(?::00)?$/.exec(written);
  const from = Number(match?.[1]);
  const until = Number(match?.[2]);
  if (!match || from >= until || until > 24) {
    throw new Error(
      `CALLING_HOURS=${value} cannot be read. Write two full hours with a dash between them, for example CALLING_HOURS=8-21`,
    );
  }
  return { from, until };
}

/**
 * A number the owner's bill depends on. "1.000" is one or a thousand, "200
 * min" is no number: nobody would notice how it was understood, so the server
 * does not guess.
 */
function wholeNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const written = secret(env[name]);
  if (written === null) return fallback;
  if (!/^\d{1,9}$/.test(written)) {
    throw new Error(
      `${name}=${env[name]} cannot be read. Write a whole number and nothing else — no point, no comma, no unit — for example ${name}=${fallback}`,
    );
  }
  return Number(written);
}

/** The short numbers users go by in the log, as an owner may type them. */
function userNumbers(value: string | undefined): string[] {
  return parts(value, LIST)
    .filter((entry) => USER_NUMBER.test(entry))
    .map((entry) => entry.toLowerCase());
}

/** The numbers of a shared server, all of them ceilings. */
function loadHosted(env: NodeJS.ProcessEnv): HostedConfig {
  return {
    callsPerUser: wholeNumber(env, 'USER_CALLS_PER_MONTH', 10),
    lettersPerUser: wholeNumber(env, 'USER_LETTERS_PER_MONTH', 20),
    minutesPerMonth: wholeNumber(env, 'TOTAL_MINUTES_PER_MONTH', 200),
    lettersPerMonth: wholeNumber(env, 'TOTAL_LETTERS_PER_MONTH', 300),
    newUsersPerDay: wholeNumber(env, 'NEW_USERS_PER_DAY', 200),
    keepDays: Math.max(1, wholeNumber(env, 'KEEP_DAYS', 30)),
    blockedUsers: userNumbers(env.BLOCKED_USERS),
    forgetUsers: userNumbers(env.FORGET_USERS),
    publisher: loadPublisher(env),
    hostingCompany: secret(env.HOSTING_COMPANY),
    // Sliplane: https://docs.sliplane.io/services/logging (December 2026).
    logDays: wholeNumber(env, 'LOG_DAYS', 0) || (env.SLIPLANE_DOMAIN ? 14 : null),
    platform: env.SLIPLANE_DOMAIN ? 'Sliplane' : env.RENDER ? 'Render' : null,
    addressHeader: secret(env.CLIENT_ADDRESS_HEADER)?.toLowerCase() ?? knownAddressHeader(env),
  };
}

/** How many real calls a day, and how long one of them may take. */
function loadCallLimits(
  env: NodeJS.ProcessEnv,
  hosted: HostedConfig | null,
): Pick<Config, 'maxCallsPerDay' | 'maxCallMinutes'> {
  const within = (minutes: number) => Math.min(120, Math.max(1, minutes));
  if (!hosted) {
    return {
      maxCallsPerDay: Math.floor(positiveNumber(env.MAX_CALLS_PER_DAY, 20)),
      maxCallMinutes: within(positiveNumber(env.MAX_CALL_MINUTES, 10)),
    };
  }
  return {
    // "0" is what somebody writes who wants the calls to stop.
    maxCallsPerDay: wholeNumber(env, 'MAX_CALLS_PER_DAY', 20),
    // One call cannot have more than there is for the whole month.
    maxCallMinutes: Math.min(
      within(wholeNumber(env, 'MAX_CALL_MINUTES', 10)),
      hosted.minutesPerMonth || Infinity,
    ),
  };
}

/** The header of the hosting services this server knows. */
function knownAddressHeader(env: NodeJS.ProcessEnv): string | null {
  // Sliplane replaces whatever a caller writes there by the caller's address.
  if (env.SLIPLANE_DOMAIN) return 'x-forwarded-for';
  // Everything that reaches a service on Render passes Cloudflare first,
  // which writes the visitor's address into this header itself. The usual
  // X-Forwarded-For is only added to there, so a caller can start it off
  // with an address of their choosing.
  if (env.RENDER) return 'cf-connecting-ip';
  return null;
}

/** The address a hosting service tells its services, so that nobody has to type it. */
function hostedAddress(env: NodeJS.ProcessEnv): string | null {
  if (env.SLIPLANE_DOMAIN?.trim()) {
    return cleanUrl(`https://${env.SLIPLANE_DOMAIN.trim().replace(/^https?:\/\//, '')}`);
  }
  return cleanUrl(env.RENDER_EXTERNAL_URL);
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

const PROVIDERS = ['mock', 'retell', 'telnyx', 'twilio'] as const;

/**
 * Who places the calls. On a server of one's own that is said in
 * CALL_PROVIDER. On a shared one, the key alone switches real calls on; the
 * rest — the voice agent, the number — it finds or makes itself.
 */
function chooseProvider(env: NodeJS.ProcessEnv, hosted: boolean): Config['provider'] {
  const said = secret(env.CALL_PROVIDER)?.toLowerCase();
  if (said) {
    const known = PROVIDERS.find((provider) => provider === said);
    if (!known) {
      throw new Error(
        `CALL_PROVIDER=${env.CALL_PROVIDER} is not known. It can be ${PROVIDERS.slice(0, -1).join(', ')} or ${PROVIDERS.at(-1)}.`,
      );
    }
    return known;
  }
  if (!hosted) return 'mock';
  const withKey: PhoneService[] = [];
  if (serviceKey(env.RETELL_API_KEY)) withKey.push('retell');
  if (serviceKey(env.TELNYX_API_KEY)) withKey.push('telnyx');
  if (serviceKey(env.TWILIO_ACCOUNT_SID) && serviceKey(env.TWILIO_AUTH_TOKEN)) withKey.push('twilio');
  if (withKey.length > 1) {
    throw new Error(
      `There are keys for several phone services (${withKey.join(', ')}). Say which one is to place the calls, for example CALL_PROVIDER=${withKey[0]}`,
    );
  }
  return withKey[0] ?? 'mock';
}

function loadVoices(env: NodeJS.ProcessEnv): Voices {
  return {
    de: secret(env.VOICE_DE) ?? undefined,
    en: secret(env.VOICE_EN) ?? undefined,
    tr: secret(env.VOICE_TR) ?? undefined,
  };
}

/** What the services need whose calls are held by Claude, on this server. */
function checkRelay(env: NodeJS.ProcessEnv, provider: PhoneService, publicBaseUrl: string | null): void {
  if (!serviceKey(env.ANTHROPIC_API_KEY)) {
    throw new Error(
      `CALL_PROVIDER=${provider} needs ANTHROPIC_API_KEY: with this phone service, it is Claude who talks on the phone.`,
    );
  }
  if (!publicBaseUrl?.startsWith('https://') && !flag(env.TUNNEL, false)) {
    throw new Error(
      `CALL_PROVIDER=${provider} needs a server that can be reached from the internet: set PUBLIC_BASE_URL=https://…, or start it with "npm run start:public".`,
    );
  }
}

export function loadConfig(given: NodeJS.ProcessEnv = process.env): Config {
  const env = unquoted(given);
  const hosted = flag(env.HOSTED, false) ? loadHosted(env) : null;
  const publicBaseUrl = cleanUrl(secret(env.PUBLIC_BASE_URL) ?? undefined) ?? (hosted ? hostedAddress(env) : null);
  if (hosted) checkHosted(env, publicBaseUrl);

  const provider = chooseProvider(env, hosted !== null);
  // On a shared server, a missing key is said on its status page instead:
  // whoever set it up looks there, and letters work without calls.
  if (!hosted && (provider === 'telnyx' || provider === 'twilio')) {
    checkRelay(env, provider, publicBaseUrl);
  }

  let telnyx: TelnyxConfig | null = null;
  if (provider === 'telnyx') {
    const apiKey = serviceKey(env.TELNYX_API_KEY);
    if (!apiKey) throw new Error('CALL_PROVIDER=telnyx needs the key of your Telnyx account in TELNYX_API_KEY');
    telnyx = {
      apiKey,
      publicKey: serviceKey(env.TELNYX_PUBLIC_KEY) ?? '',
      connectionId: serviceKey(env.TELNYX_CONNECTION_ID) ?? '',
      fromNumber: numberIn(env.TELNYX_FROM_NUMBER ?? '') ?? '',
      voices: loadVoices(env),
    };
  }

  let twilio: TwilioConfig | null = null;
  if (provider === 'twilio') {
    const accountSid = serviceKey(env.TWILIO_ACCOUNT_SID);
    const authToken = serviceKey(env.TWILIO_AUTH_TOKEN);
    if (!accountSid || !authToken) {
      throw new Error('CALL_PROVIDER=twilio needs TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN of your Twilio account');
    }
    twilio = {
      accountSid,
      authToken,
      fromNumber: numberIn(env.TWILIO_FROM_NUMBER ?? '') ?? '',
      voices: loadVoices(env),
    };
  }

  let retell: RetellConfig | null = null;
  if (provider === 'retell') {
    const apiKey = serviceKey(env.RETELL_API_KEY);
    const fromNumber = secret(env.RETELL_FROM_NUMBER) ?? '';
    const agentId = serviceKey(env.RETELL_AGENT_ID) ?? '';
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
    allowedCountryPrefixes: loadCountries(
      env.ALLOWED_COUNTRY_PREFIXES,
      // Real calls of strangers go to Germany only, until whoever pays for
      // them says otherwise: a minute to a Turkish mobile costs many times as much.
      hosted && provider !== 'mock' ? '+49' : '+49,+90,+44,+1',
    ),
    // The built-in list stays whatever is set: a list copied half would
    // otherwise unblock the emergency numbers without anyone noticing.
    blockedPrefixes: DEFAULT_BLOCKED_PREFIXES,
    // What the owner refuses on top of it — always, whatever else is allowed.
    alwaysBlockedPrefixes: numbers(env.BLOCKED_NUMBER_PREFIXES),
    mayCallAgain: numbers(env.MAY_CALL_AGAIN),
    forgetNumbers: numbers(env.FORGET_NUMBERS),
    testNumbers: numbers(env.TEST_NUMBERS),
    idleEntries: idleEntries(env),
    ...loadCallLimits(env, hosted),
    callingHours: loadCallingHours(env.CALLING_HOURS, hosted !== null),
    retell,
    telnyx,
    twilio,
    anthropicApiKey: serviceKey(env.ANTHROPIC_API_KEY),
    anthropicModel: env.ANTHROPIC_MODEL?.trim() || 'claude-opus-5-5',
    anthropicLiveModel: env.ANTHROPIC_LIVE_MODEL?.trim() || 'claude-sonnet-5-5',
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
    config.provider !== 'mock' ||
    config.anthropicApiKey !== null ||
    config.publicBaseUrl !== null ||
    config.tunnel
  );
}
