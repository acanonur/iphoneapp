import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import type { TelnyxConfig } from '../config.js';
import { countryCodes } from '../countries.js';
import type { TaskStore } from '../db.js';
import { chooseNumber, phoneProblem, type NotReady } from '../phone-state.js';
import {
  NotPlaced,
  bySipCode,
  header,
  type Delivery,
  type DialRequest,
  type LineEnding,
  type LineReport,
  type PhoneLine,
} from '../relay/line.js';
import type { CallErrorCode, Language } from '../types.js';

/**
 * Telnyx: places the call, turns speech into text and text into speech, and
 * holds the conversation with this server (its "Conversation Relay").
 *
 * Documentation: developers.telnyx.com — Dial, Conversation Relay, Voice API
 * webhooks. What is written there and matters here is noted where it is used.
 */

const API = 'https://api.telnyx.com/v2';
const ANSWER_WITHIN_MS = 20_000;

// MARK: - Asking Telnyx

export interface TelnyxProblem {
  code: string;
  title: string;
  detail: string;
  /** The field of the request it is about: "/to". */
  pointer: string;
}

export class TelnyxError extends Error {
  constructor(
    readonly status: number,
    readonly problems: TelnyxProblem[],
  ) {
    const first = problems[0];
    const said = first ? [first.code, first.title, first.detail].filter(Boolean).join(' — ') : '';
    super(`${status}: ${said || 'no reason given'}`);
    this.name = 'TelnyxError';
  }

  has(...codes: string[]): boolean {
    return this.problems.some((problem) => codes.includes(problem.code));
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function problemsIn(body: unknown): TelnyxProblem[] {
  const errors = (body as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(errors)) return [];
  return errors.map((entry: Record<string, unknown>) => ({
    code: text(entry?.code),
    title: text(entry?.title),
    detail: text(entry?.detail),
    pointer: text((entry?.source as { pointer?: unknown } | undefined)?.pointer),
  }));
}

export class TelnyxApi {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async ask<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: object): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${API}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      throw new Error(`network: ${cause ?? (error instanceof Error ? error.message : String(error))}`);
    }
    const answer: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new TelnyxError(response.status, problemsIn(answer));
    return answer as T;
  }
}

// MARK: - Why a call is not placed

/** Codes of the telephone side, as they stand in an answer: "… D13". */
const PHONE_CODE = /\b(D\d{1,2}|TM1)\b/;

/** The destination, or the way to it, is closed: country not switched on, too dear, no route. */
const CLOSED = new Set([
  'D9', 'D10', 'D11', 'D12', 'D13', 'D14', 'D15', 'D16', 'D17', 'D24', 'D40', 'D41', 'D59', 'TM1',
]);

/** Not the number, but the account: not verified, no credit, too many calls at once. */
const ACCOUNT = [
  '10009', // key
  '10010', // not allowed
  '10011', // too many requests
  '20006',
  '20012',
  '20013', // blocked
  '20014', // not verified
  '20100', // no funds
  '90041', // calls at once
  '90042',
  '90043',
  '90103', // calls per second
];

function notPlaced(error: unknown): unknown {
  if (!(error instanceof TelnyxError)) return error;
  const words = error.problems.map((problem) => `${problem.code} ${problem.detail}`).join(' ');
  const phoneCode = PHONE_CODE.exec(words)?.[1];
  let code: CallErrorCode = 'provider_error';
  if (phoneCode) {
    code = CLOSED.has(phoneCode) ? 'blocked' : 'provider_account';
  } else if (error.has('10002', '10016')) {
    // A number that is none — the one to call, or the one to call from.
    const own = error.problems.some((problem) => problem.pointer.endsWith('from'));
    code = own ? 'provider_account' : 'invalid_number';
  } else if (error.has(...ACCOUNT) || [401, 402, 403, 429].includes(error.status)) {
    code = 'provider_account';
  }
  return new NotPlaced(code, `Telnyx: ${error.message}`);
}

/** What the end of a call means, from the report about it. */
function endingOf(payload: Record<string, unknown>): LineEnding {
  const cause = text(payload.hangup_cause) || 'no cause given';
  const sip = Number.parseInt(text(payload.sip_hangup_cause), 10);
  const detail = `Telnyx: ${cause}${Number.isNaN(sip) ? '' : ` (${sip})`}`;
  switch (cause) {
    case 'normal_clearing':
      return { errorCode: null, detail, fromHere: text(payload.hangup_source) === 'caller' };
    case 'time_limit':
      return { errorCode: null, detail };
    case 'user_busy':
      return { errorCode: 'busy', detail };
    case 'call_rejected':
      return { errorCode: sip === 403 ? 'blocked' : 'declined', detail };
    case 'no_answer':
    case 'timeout':
    case 'originator_cancel':
      return { errorCode: 'no_answer', detail };
    case 'not_found':
      return { errorCode: 'invalid_number', detail };
    default:
      return { errorCode: bySipCode(sip) ?? 'provider_error', detail };
  }
}

// MARK: - Whether a report is genuine

/** What stands in front of the 32 bytes of an Ed25519 key in its standard form (SPKI). */
const ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
/** A report may be this old, or this far ahead. */
const TOLERANCE_MS = 5 * 60_000;

/** The account's public key, as the portal shows it. Null if it is none. */
export function telnyxPublicKey(shown: string): KeyObject | null {
  const raw = Buffer.from(shown.trim(), 'base64');
  if (raw.length !== 32) return null;
  try {
    return createPublicKey({
      key: Buffer.concat([ED25519_PREFIX, raw]),
      format: 'der',
      type: 'spki',
    });
  } catch {
    return null;
  }
}

/** Telnyx signs "<timestamp>|<body>" with the private half of that key. */
export function isFromTelnyx(delivery: Delivery, key: KeyObject): boolean {
  const timestamp = header(delivery.headers, 'telnyx-timestamp');
  const signature = Buffer.from(header(delivery.headers, 'telnyx-signature-ed25519'), 'base64');
  if (!/^\d{1,12}$/.test(timestamp) || signature.length !== 64) return false;
  if (Math.abs((delivery.now ?? Date.now()) - Number(timestamp) * 1000) > TOLERANCE_MS) return false;
  return verify(null, Buffer.concat([Buffer.from(`${timestamp}|`), delivery.body]), key, signature);
}

// MARK: - The line

/**
 * Voices of Microsoft's, which Telnyx offers without a contract of one's own.
 * To be exchanged with VOICE_DE, VOICE_TR and VOICE_EN.
 */
const VOICES: Record<Language, string> = {
  de: 'Azure.de-DE-SeraphinaMultilingualNeural',
  tr: 'Azure.tr-TR-EmelNeural',
  en: 'Azure.en-GB-SoniaNeural',
};

/**
 * Who writes down what is said. Only Deepgram's "Flux" sends the words while
 * they are being spoken, and knows by itself when somebody has finished — but
 * it does not speak Turkish. Google does, sentence by sentence.
 */
const RECOGNITION: Record<Language, object> = {
  de: {
    transcription_engine: 'Deepgram',
    transcription_engine_config: {
      transcription_model: 'deepgram/flux-multi',
      language: 'de',
      interim_results: true,
    },
  },
  en: {
    transcription_engine: 'Deepgram',
    transcription_engine_config: {
      transcription_model: 'deepgram/flux-multi',
      language: 'en',
      interim_results: true,
    },
  },
  tr: { transcription_engine: 'Google' },
};

export class TelnyxLine implements PhoneLine {
  readonly name = 'telnyx';
  private readonly api: TelnyxApi;
  private readonly key: KeyObject | null;
  private connectionId: string;
  private fromNumber: string;

  constructor(
    private readonly config: TelnyxConfig,
    options: { fetch?: typeof fetch } = {},
  ) {
    this.api = new TelnyxApi(config.apiKey, options.fetch);
    this.key = telnyxPublicKey(config.publicKey);
    this.connectionId = config.connectionId;
    this.fromNumber = config.fromNumber;
  }

  /** What `prepareTelnyx` has found or made. */
  use({ connectionId, fromNumber }: { connectionId: string; fromNumber: string }): void {
    this.connectionId = connectionId;
    this.fromNumber = fromNumber;
  }

  sentencesOnly(language: Language): boolean {
    return language === 'tr';
  }

  async dial(request: DialRequest): Promise<string> {
    if (!this.connectionId || !this.fromNumber) {
      throw new NotPlaced('provider_account', 'The number to call from has not been set up yet');
    }
    try {
      const answer = await this.api.ask<{ data?: { call_control_id?: string } }>('POST', '/calls', {
        connection_id: this.connectionId,
        to: request.to,
        from: this.fromNumber,
        timeout_secs: request.ringSeconds,
        // By default Telnyx rings the number again by another route when
        // nobody answers in time.
        retry_on_timeout: false,
        time_limit_secs: Math.max(60, Math.round(request.maxSeconds)),
        // Comes back with every report about this call.
        client_state: Buffer.from(request.taskId).toString('base64'),
        // One request, one call: a second one with the same id is ignored.
        command_id: request.taskId,
        webhook_url: request.eventsUrl,
        webhook_url_method: 'POST',
        // Begins by itself when somebody picks up. Nothing here asks for a
        // recording, and nothing may.
        conversation_relay_config: {
          url: request.relayUrl,
          language: request.language,
          voice: this.config.voices[request.language] ?? VOICES[request.language],
          interruptible: 'speech',
          events: ['speaker-events', 'tokens-played'],
          ...RECOGNITION[request.language],
        },
      });
      const callId = answer.data?.call_control_id;
      if (!callId) throw new Error('Telnyx took the call but did not name it');
      return callId;
    } catch (error) {
      throw notPlaced(error);
    }
  }

  async hangUp(callId: string): Promise<void> {
    try {
      await this.api.ask('POST', `/calls/${encodeURIComponent(callId)}/actions/hangup`, {});
    } catch (error) {
      // Over already, or never there: that is what was wanted.
      if (error instanceof TelnyxError && (error.status === 404 || error.has('90018', '90015'))) return;
      throw error;
    }
  }

  read(delivery: Delivery): LineReport | 'not_authentic' | null {
    if (!this.key || !isFromTelnyx(delivery, this.key)) return 'not_authentic';
    let data: { event_type?: unknown; payload?: Record<string, unknown> } | undefined;
    try {
      data = (JSON.parse(delivery.body.toString('utf8')) as { data?: typeof data }).data;
    } catch {
      return null;
    }
    const payload = data?.payload;
    if (!payload || typeof payload !== 'object') return null;
    const about = {
      callId: text(payload.call_control_id) || null,
      taskId: Buffer.from(text(payload.client_state), 'base64').toString('utf8') || null,
    };
    switch (data?.event_type) {
      case 'call.initiated':
        // Also reported when somebody calls the number: that is not our call.
        return about.taskId ? { ...about, event: { type: 'placed' } } : null;
      case 'call.answered':
        return { ...about, event: { type: 'answered' } };
      case 'call.hangup':
        return { ...about, event: { type: 'over', ending: endingOf(payload) } };
      default:
        return null;
    }
  }
}

// MARK: - Setting up the account

/** Under this name the server finds again what it made in the account. */
const NAME = 'Yaver';
const NUMBER_SETTING = 'telnyx_from_number';

/**
 * Brakes at Telnyx itself, for the day something goes wrong here: no minute
 * may cost more than this — calls to Turkish mobiles are the dearest ones it
 * has to allow — and no day more than that. Set when the profile is made;
 * what the owner changes in the portal later stays as it is.
 */
const DEAREST_MINUTE_USD = 0.5;
const DEAREST_DAY_USD = '20.00';

interface VoiceProfile {
  id?: string;
  name?: string;
  enabled?: boolean;
  whitelisted_destinations?: string[];
}

interface VoiceApplication {
  id?: string;
  application_name?: string;
  active?: boolean;
  webhook_event_url?: string;
  outbound?: { outbound_voice_profile_id?: string | number | null } | null;
}

/**
 * Gets the Telnyx account ready: finds the number to call from, and makes the
 * two things a call needs there — a voice profile (which countries, at what
 * price) and a voice application — or brings them up to date. The owner only
 * pastes the keys and buys the number. Safe to run at every start; it changes
 * nothing that is as it should be.
 */
export async function prepareTelnyx(
  config: TelnyxConfig,
  store: TaskStore,
  options: {
    fetch?: typeof fetch;
    /** Where reports about calls go, should a call not say so itself. */
    eventsUrl: string;
    allowedCountryPrefixes: string[];
    say?: (line: string) => void;
  },
): Promise<{ ready: true; connectionId: string; fromNumber: string } | NotReady> {
  if (!telnyxPublicKey(config.publicKey)) return phoneProblem('telnyx', 'no_public_key');
  const api = new TelnyxApi(config.apiKey, options.fetch);
  try {
    const numbers = await api.ask<{ data?: Array<{ phone_number?: string }> }>(
      'GET',
      `/phone_numbers?${new URLSearchParams({ 'filter[status]': 'active', 'page[size]': '100' })}`,
    );
    const number = chooseNumber(
      'telnyx',
      (numbers.data ?? []).flatMap((entry) => (entry.phone_number ? [entry.phone_number] : [])),
      config.fromNumber,
      store.getSetting(NUMBER_SETTING),
    );
    if (typeof number !== 'string') return number;
    store.setSetting(NUMBER_SETTING, number);

    // An application the owner made and named is used as it is.
    const connectionId =
      config.connectionId ||
      (await prepareApplication(api, options.eventsUrl, await prepareProfile(api, options)));
    return { ready: true, connectionId, fromNumber: number };
  } catch (error) {
    if (error instanceof TelnyxError && (error.status === 401 || error.has('10009'))) {
      return phoneProblem('telnyx', 'key_refused');
    }
    return phoneProblem('telnyx', 'unreachable', error instanceof Error ? error.message : String(error));
  }
}

async function prepareProfile(
  api: TelnyxApi,
  options: { allowedCountryPrefixes: string[]; say?: (line: string) => void },
): Promise<string> {
  const { codes, unknown } = countryCodes(options.allowedCountryPrefixes);
  if (unknown.length > 0) {
    options.say?.(
      `! This server does not know which country ${unknown.join(', ')} is. For calls there, add the country at portal.telnyx.com → Voice → Outbound Voice Profiles → ${NAME}.`,
    );
  }
  const list = await api.ask<{ data?: VoiceProfile[] }>(
    'GET',
    `/outbound_voice_profiles?${new URLSearchParams({ 'filter[name][contains]': NAME, 'page[size]': '100' })}`,
  );
  const known = (list.data ?? []).find((profile) => profile.name === NAME);
  if (known?.id) {
    const open = known.whitelisted_destinations ?? [];
    const missing = codes.filter((code) => !open.includes(code));
    if (missing.length > 0 || known.enabled === false) {
      await api.ask('PATCH', `/outbound_voice_profiles/${encodeURIComponent(known.id)}`, {
        name: NAME,
        enabled: true,
        whitelisted_destinations: [...open, ...missing],
      });
    }
    return known.id;
  }
  const made = await api.ask<{ data?: VoiceProfile }>('POST', '/outbound_voice_profiles', {
    name: NAME,
    traffic_type: 'conversational',
    service_plan: 'global',
    enabled: true,
    // Without this list, only the US and Canada can be called.
    whitelisted_destinations: codes,
    max_destination_rate: DEAREST_MINUTE_USD,
    daily_spend_limit: DEAREST_DAY_USD,
    daily_spend_limit_enabled: true,
  });
  if (!made.data?.id) throw new Error('Telnyx made no voice profile');
  return made.data.id;
}

async function prepareApplication(
  api: TelnyxApi,
  eventsUrl: string,
  profileId: string,
): Promise<string> {
  const wanted = {
    application_name: NAME,
    webhook_event_url: eventsUrl,
    active: true,
    outbound: { outbound_voice_profile_id: profileId },
  };
  const list = await api.ask<{ data?: VoiceApplication[] }>(
    'GET',
    `/call_control_applications?${new URLSearchParams({ 'filter[application_name][contains]': NAME, 'page[size]': '100' })}`,
  );
  const known = (list.data ?? []).find((application) => application.application_name === NAME);
  if (known?.id) {
    const upToDate =
      known.active !== false &&
      known.webhook_event_url === eventsUrl &&
      text(known.outbound?.outbound_voice_profile_id) === profileId;
    if (!upToDate) {
      await api.ask('PATCH', `/call_control_applications/${encodeURIComponent(known.id)}`, wanted);
    }
    return known.id;
  }
  const made = await api.ask<{ data?: VoiceApplication }>('POST', '/call_control_applications', {
    ...wanted,
    // The place in the European Union where the sound passes through.
    anchorsite_override: 'Amsterdam, Netherlands',
    webhook_api_version: '2',
    redact_dtmf_debug_logging: true,
  });
  if (!made.data?.id) throw new Error('Telnyx made no voice application');
  return made.data.id;
}
