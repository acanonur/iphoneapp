import { createHmac, timingSafeEqual } from 'node:crypto';
import type { TwilioConfig } from '../config.js';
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
 * Twilio: places the call, turns speech into text and text into speech, and
 * holds the conversation with this server (its "Conversation Relay", which
 * Telnyx has modelled its own on).
 *
 * Documentation: twilio.com/docs/voice — Calls resource, <ConversationRelay>,
 * security. What is written there and matters here is noted where it is used.
 */

const API = 'https://api.twilio.com/2010-04-01';
const ANSWER_WITHIN_MS = 20_000;

// MARK: - Asking Twilio

export class TwilioError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
    message: string,
  ) {
    super(`${status}: ${code ? `${code} — ` : ''}${message || 'no reason given'}`);
    this.name = 'TwilioError';
  }
}

export class TwilioApi {
  constructor(
    private readonly accountSid: string,
    private readonly authToken: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async ask<T>(method: 'GET' | 'POST', path: string, form?: Array<[string, string]>): Promise<T> {
    const credentials = Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64');
    let response: Response;
    try {
      response = await this.fetchImpl(`${API}/Accounts/${this.accountSid}${path}`, {
        method,
        headers: {
          authorization: `Basic ${credentials}`,
          accept: 'application/json',
          ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
        signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      throw new Error(`network: ${cause ?? (error instanceof Error ? error.message : String(error))}`);
    }
    const answer = (await response.json().catch(() => null)) as {
      code?: unknown;
      message?: unknown;
    } | null;
    if (!response.ok) {
      throw new TwilioError(
        response.status,
        typeof answer?.code === 'number' ? answer.code : null,
        typeof answer?.message === 'string' ? answer.message : '',
      );
    }
    return answer as T;
  }
}

// MARK: - Why a call is not placed

const REASONS: Record<number, CallErrorCode> = {
  21201: 'invalid_number', // none given
  21211: 'invalid_number',
  21214: 'invalid_number', // cannot be reached
  21217: 'invalid_number',
  13223: 'invalid_number',
  13224: 'invalid_number',
  21203: 'blocked', // calls abroad are off
  21215: 'blocked', // the country is off
  21216: 'blocked', // Twilio does not connect it
  13225: 'blocked',
  13227: 'blocked',
  10001: 'provider_account', // not active
  10002: 'provider_account', // a trial account
  10004: 'provider_account', // calls at once
  20003: 'provider_account', // key, or no credit
  20005: 'provider_account',
  20429: 'provider_account', // too many requests
  21210: 'provider_account', // the number to call from
  21212: 'provider_account',
  21213: 'provider_account',
  21219: 'provider_account', // trial: only verified numbers
  21264: 'provider_account',
};

function notPlaced(error: unknown): unknown {
  if (!(error instanceof TwilioError)) return error;
  const code =
    (error.code ? REASONS[error.code] : undefined) ??
    ([401, 402, 403, 429].includes(error.status) ? 'provider_account' : 'provider_error');
  return new NotPlaced(code, `Twilio: ${error.message}`);
}

/** What the end of a call means, from the report about it. */
function endingOf(status: string, form: URLSearchParams): LineEnding {
  const sip = Number.parseInt(form.get('SipResponseCode') ?? '', 10);
  const detail = `Twilio: ${status}${Number.isNaN(sip) ? '' : ` (${sip})`}`;
  switch (status) {
    case 'busy':
      return { errorCode: 'busy', detail };
    case 'no-answer': {
      // Twilio says so of a call that was turned away, too.
      const code = bySipCode(sip);
      return { errorCode: code === 'declined' ? code : 'no_answer', detail };
    }
    case 'canceled':
      return { errorCode: 'no_answer', detail };
    case 'failed':
      // Taken, and broken off after that — or not a number that can be called.
      if (sip >= 200 && sip < 300) return { errorCode: 'technical', detail };
      return { errorCode: bySipCode(sip) ?? 'invalid_number', detail };
    default:
      return { errorCode: null, detail };
  }
}

// MARK: - Whether a report is genuine

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Twilio signs the address it was given together with everything it sends:
 * the fields sorted by name, name and value one after the other.
 */
export function signedByTwilio(url: string, form: URLSearchParams, authToken: string): string {
  const fields = [...form.entries()].sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0));
  return createHmac('sha1', authToken)
    .update(url + fields.map(([name, value]) => name + value).join(''), 'utf8')
    .digest('base64');
}

/**
 * The address with its port and without: Twilio's own library tries both,
 * "since sig generation on back end is inconsistent".
 */
function bothWays(url: string): string[] {
  const parts = /^(https?):\/\/([^/:?#]+)(?::\d+)?(.*)$/s.exec(url);
  if (!parts) return [url];
  const [, scheme, host, rest] = parts;
  const port = new URL(url).port || (scheme === 'https' ? '443' : '80');
  return [`${scheme}://${host}${rest}`, `${scheme}://${host}:${port}${rest}`];
}

export function isFromTwilio(delivery: Delivery, form: URLSearchParams, authToken: string): boolean {
  const signature = header(delivery.headers, 'x-twilio-signature');
  return bothWays(delivery.url).some((url) => same(signature, signedByTwilio(url, form, authToken)));
}

// MARK: - The line

function attribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** British English, but American where an American picks up. */
function localeOf(language: Language, number: string): string {
  if (language === 'en') return number.startsWith('+1') ? 'en-US' : 'en-GB';
  return { de: 'de-DE', tr: 'tr-TR' }[language];
}

/** The name of a task inside the address reports go to. */
const TASK_FIELD = 'task';

export class TwilioLine implements PhoneLine {
  readonly name = 'twilio';
  private readonly api: TwilioApi;
  private fromNumber: string;

  constructor(
    private readonly config: TwilioConfig,
    options: { fetch?: typeof fetch } = {},
  ) {
    this.api = new TwilioApi(config.accountSid, config.authToken, options.fetch);
    this.fromNumber = config.fromNumber;
  }

  /** What `prepareTwilio` has found. */
  use({ fromNumber }: { fromNumber: string }): void {
    this.fromNumber = fromNumber;
  }

  /** The words come as they are spoken in all three languages. */
  sentencesOnly(): boolean {
    return false;
  }

  async dial(request: DialRequest): Promise<string> {
    if (!this.fromNumber) {
      throw new NotPlaced('provider_account', 'The number to call from has not been set up yet');
    }
    const reports = new URL(request.eventsUrl);
    reports.searchParams.set(TASK_FIELD, request.taskId);
    try {
      const answer = await this.api.ask<{ sid?: string }>('POST', '/Calls.json', [
        ['To', request.to],
        ['From', this.fromNumber],
        ['Twiml', this.instructions(request)],
        ['Timeout', String(request.ringSeconds)],
        ['TimeLimit', String(Math.round(request.maxSeconds))],
        ['StatusCallback', reports.href],
        ['StatusCallbackMethod', 'POST'],
        ['StatusCallbackEvent', 'initiated'],
        ['StatusCallbackEvent', 'answered'],
        ['StatusCallbackEvent', 'completed'],
      ]);
      if (!answer.sid) throw new Error('Twilio took the call but did not name it');
      return answer.sid;
    } catch (error) {
      throw notPlaced(error);
    }
  }

  /**
   * What Twilio does when somebody picks up: connect them to this server, and
   * nothing after that — so the call ends when the conversation does. Nothing
   * here asks for a recording, and nothing may.
   */
  private instructions({ relayUrl, language, to }: DialRequest): string {
    // "Google/de-DE-Chirp3-HD-Aoede"; without a company, one of ElevenLabs'.
    const [company, voice] = (() => {
      const chosen = this.config.voices[language];
      if (!chosen) return [null, null];
      const slash = chosen.indexOf('/');
      return slash === -1 ? ['ElevenLabs', chosen] : [chosen.slice(0, slash), chosen.slice(slash + 1)];
    })();
    const attributes: Record<string, string> = {
      url: relayUrl,
      language: localeOf(language, to),
      ...(company && voice ? { ttsProvider: company, voice } : {}),
      // The words as they come, and the end of a turn by what was said
      // rather than by a pause: people look things up while they talk.
      partialPrompts: 'true',
      turnDetection: 'true',
      // "Mhm" and "ja" while somebody listens are no interruption. What is
      // said into the opening, which nobody can interrupt, is heard all the same.
      interruptible: 'speech',
      interruptSensitivity: 'medium',
      ignoreBackchannel: 'true',
      reportInputDuringAgentSpeech: 'speech',
      events: 'speaker-events tokens-played',
      elevenlabsTextNormalization: 'on',
      profanityFilter: 'false',
    };
    const written = Object.entries(attributes)
      .map(([name, value]) => `${name}="${attribute(value)}"`)
      .join(' ');
    return `<Response><Connect><ConversationRelay ${written}/></Connect></Response>`;
  }

  async hangUp(callId: string): Promise<void> {
    try {
      // Ends it whether it is ringing or going on.
      await this.api.ask('POST', `/Calls/${encodeURIComponent(callId)}.json`, [['Status', 'completed']]);
    } catch (error) {
      // Over already, or never there: that is what was wanted.
      if (error instanceof TwilioError && (error.status === 404 || error.code === 21220)) return;
      throw error;
    }
  }

  read(delivery: Delivery): LineReport | 'not_authentic' | null {
    const form = new URLSearchParams(delivery.body.toString('utf8'));
    if (!isFromTwilio(delivery, form, this.config.authToken)) return 'not_authentic';
    const status = form.get('CallStatus') ?? '';
    const about = {
      callId: form.get('CallSid'),
      taskId: new URL(delivery.url).searchParams.get(TASK_FIELD),
    };
    switch (status) {
      case 'initiated':
      case 'ringing':
        return about.taskId ? { ...about, event: { type: 'placed' } } : null;
      case 'in-progress':
        return { ...about, event: { type: 'answered' } };
      case 'completed':
      case 'busy':
      case 'no-answer':
      case 'canceled':
      case 'failed':
        return { ...about, event: { type: 'over', ending: endingOf(status, form) } };
      default:
        return null;
    }
  }
}

// MARK: - Setting up the account

const NUMBER_SETTING = 'twilio_from_number';

/**
 * Finds the number to call from. There is nothing else to make at Twilio:
 * every call brings along what is to happen on it. Which countries may be
 * called is switched on by the owner (Geo permissions).
 */
export async function prepareTwilio(
  config: TwilioConfig,
  store: TaskStore,
  options: { fetch?: typeof fetch } = {},
): Promise<{ ready: true; fromNumber: string } | NotReady> {
  const api = new TwilioApi(config.accountSid, config.authToken, options.fetch);
  try {
    const answer = await api.ask<{
      incoming_phone_numbers?: Array<{ phone_number?: string; capabilities?: { voice?: boolean } }>;
    }>('GET', '/IncomingPhoneNumbers.json?PageSize=100');
    const number = chooseNumber(
      'twilio',
      (answer.incoming_phone_numbers ?? []).flatMap((entry) =>
        entry.phone_number && entry.capabilities?.voice !== false ? [entry.phone_number] : [],
      ),
      config.fromNumber,
      store.getSetting(NUMBER_SETTING),
    );
    if (typeof number !== 'string') return number;
    store.setSetting(NUMBER_SETTING, number);
    return { ready: true, fromNumber: number };
  } catch (error) {
    if (error instanceof TwilioError && error.status === 401) return phoneProblem('twilio', 'key_refused');
    return phoneProblem('twilio', 'unreachable', error instanceof Error ? error.message : String(error));
  }
}
