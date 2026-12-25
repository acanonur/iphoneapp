import { generateKeyPairSync, sign } from 'node:crypto';
import WebSocket from 'ws';
import type { App } from '../src/app.js';
import { signedByTwilio } from '../src/providers/twilio.js';

/**
 * Stand-ins for the two phone companies whose relays this server can use, and
 * for Claude on the phone. They answer the way the companies' documentation
 * says they do; nothing here leaves the computer.
 */

export const PUBLIC_URL = 'https://yaver.example.com';
export const FROM_NUMBER = '+4930555000';

export interface Asked {
  method: string;
  url: URL;
  headers: Headers;
  /** The body as it was sent. */
  raw: string;
  /** What the body says: JSON or form fields. */
  body: any;
}

export type Answer = { status?: number; body?: unknown } | undefined | null | void;

function network(respond: (asked: Asked) => Answer | Promise<Answer>) {
  const requests: Asked[] = [];
  const fetchImpl = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const [input, init] = args;
    const raw = typeof init?.body === 'string' ? init.body : '';
    const headers = new Headers(init?.headers);
    const asked: Asked = {
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      headers,
      raw,
      body: !raw
        ? undefined
        : headers.get('content-type')?.includes('json')
          ? JSON.parse(raw)
          : Object.fromEntries(new URLSearchParams(raw)),
    };
    requests.push(asked);
    const answer = (await respond(asked)) ?? {};
    return new Response(JSON.stringify(answer.body ?? {}), {
      status: answer.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetch: fetchImpl as typeof fetch, requests };
}

/** A call as this server asked for it. */
export interface Dialled {
  to: string;
  taskId: string;
  relayUrl: string;
  eventsUrl: string;
}

export interface Company {
  name: 'telnyx' | 'twilio';
  env: NodeJS.ProcessEnv;
  fetch: typeof fetch;
  requests: Asked[];
  /** What to answer instead, for a request a test is about. */
  instead: (asked: Asked) => Answer | Promise<Answer>;
  /** The numbers in the account. */
  numbers: string[];
  /** The company's name for the nth call. */
  callId(index?: number): string;
  dialled(index?: number): Dialled;
  dials(): Asked[];
  hangUps(): string[];
  /** How the company answers a request it refuses. */
  refusal(kind: 'invalid_number' | 'account' | 'blocked'): Answer;
  /** The report about a call, signed as the company signs it. */
  report(
    what: 'placed' | 'answered' | 'completed' | 'busy' | 'no_answer' | 'declined' | 'invalid_number' | 'technical',
    options?: {
      index?: number;
      taskId?: string;
      url?: string;
      forged?: boolean;
      at?: number;
      /** The call was ended by this server. Only Telnyx says so. */
      fromHere?: boolean;
      /** The call has another id than the one that was asked for. */
      callId?: string;
    },
  ): { url: string; headers: Record<string, string>; payload: string };
  /** The first thing it says on a connection. */
  setup(callId?: string): object;
}

const pathOf = (url: string) => {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
};

// MARK: - Telnyx

const telnyxKeys = generateKeyPairSync('ed25519');
/** The public key the way the portal shows it: the last 32 bytes, in Base64. */
export const TELNYX_PUBLIC_KEY = telnyxKeys.publicKey
  .export({ format: 'der', type: 'spki' })
  .subarray(-32)
  .toString('base64');

export function signTelnyx(payload: string, timestamp: string): string {
  return sign(null, Buffer.from(`${timestamp}|${payload}`), telnyxKeys.privateKey).toString('base64');
}

export interface TelnyxCompany extends Company {
  /** What has been made in the account. */
  profiles: any[];
  applications: any[];
}

export function telnyx(): TelnyxCompany {
  const profiles: any[] = [];
  const applications: any[] = [];
  const net = network(async (asked) => {
    const special = await company.instead(asked);
    if (special) return special;
    const path = asked.url.pathname.replace('/v2', '');
    if (path === '/phone_numbers') {
      return {
        body: { data: company.numbers.map((phone_number) => ({ phone_number, status: 'active' })) },
      };
    }
    for (const [name, list, status] of [
      ['/outbound_voice_profiles', profiles, 200],
      ['/call_control_applications', applications, 201],
    ] as const) {
      if (path === name && asked.method === 'GET') return { body: { data: list } };
      if (path === name) {
        const made = { id: `${list === profiles ? 'profile' : 'application'}-${list.length + 1}`, ...asked.body };
        list.push(made);
        return { status, body: { data: made } };
      }
      if (path.startsWith(`${name}/`)) {
        const known = list.find((entry) => entry.id === path.split('/').at(-1));
        Object.assign(known, asked.body);
        return { body: { data: known } };
      }
    }
    if (path === '/calls') return { body: { data: { call_control_id: company.callId(company.dials().length - 1) } } };
    return { body: { data: { result: 'ok' } } };
  });
  const company: TelnyxCompany = {
    ...net,
    name: 'telnyx',
    env: { TELNYX_API_KEY: 'KEY_telnyx_test', TELNYX_PUBLIC_KEY },
    profiles,
    applications,
    instead: () => null,
    numbers: [FROM_NUMBER],
    callId: (index = 0) => `v3:call+${index}/x`,
    dials: () => net.requests.filter((asked) => asked.url.pathname === '/v2/calls'),
    dialled(index = 0) {
      const { body } = company.dials()[index]!;
      return {
        to: body.to,
        taskId: Buffer.from(body.client_state, 'base64').toString(),
        relayUrl: body.conversation_relay_config.url,
        eventsUrl: body.webhook_url,
      };
    },
    hangUps: () =>
      net.requests
        .filter((asked) => asked.url.pathname.endsWith('/actions/hangup'))
        .map((asked) => decodeURIComponent(asked.url.pathname.split('/').at(-3)!)),
    refusal(kind) {
      const error = {
        invalid_number: { code: '10016', title: 'Phone number must be in +E164 format', source: { pointer: '/to' } },
        account: { code: '20100', title: 'Insufficient Funds', detail: 'You have no credit' },
        blocked: { code: '10010', title: 'Authorization failed', detail: 'Dialed number is not included in whitelisted countries D13' },
      }[kind];
      return { status: kind === 'account' ? 402 : kind === 'blocked' ? 403 : 422, body: { errors: [error] } };
    },
    report(what, options = {}) {
      const dialled = company.dialled(options.index);
      const details = {
        placed: { direction: 'outgoing', state: 'parked' },
        answered: {},
        completed: { hangup_cause: 'normal_clearing', hangup_source: 'callee', sip_hangup_cause: '200' },
        busy: { hangup_cause: 'user_busy', sip_hangup_cause: '486' },
        no_answer: { hangup_cause: 'timeout', sip_hangup_cause: 'unspecified' },
        declined: { hangup_cause: 'call_rejected', sip_hangup_cause: '603' },
        invalid_number: { hangup_cause: 'not_found', sip_hangup_cause: '404' },
        technical: { hangup_cause: 'unspecified', sip_hangup_cause: '503' },
      }[what];
      const payload = JSON.stringify({
        data: {
          record_type: 'event',
          event_type: { placed: 'call.initiated', answered: 'call.answered' }[what as string] ?? 'call.hangup',
          id: '0ccc7b54-4df3-4bca-a65a-3da1ecc777f0',
          occurred_at: '2026-12-25T12:00:00.000000Z',
          payload: {
            call_control_id: options.callId ?? company.callId(options.index),
            connection_id: 'application-1',
            client_state: Buffer.from(options.taskId ?? dialled.taskId).toString('base64'),
            ...details,
            ...(options.fromHere ? { hangup_source: 'caller' } : {}),
          },
        },
        meta: { attempt: 1 },
      });
      const timestamp = String(Math.floor((options.at ?? Date.now()) / 1000));
      return {
        url: pathOf(options.url ?? dialled.eventsUrl),
        headers: {
          'content-type': 'application/json',
          'telnyx-timestamp': timestamp,
          'telnyx-signature-ed25519': signTelnyx(options.forged ? `${payload} ` : payload, timestamp),
        },
        payload,
      };
    },
    setup: (callId = company.callId()) => ({
      type: 'setup',
      sessionId: 's-1',
      callControlId: callId,
      callSid: callId,
      from: FROM_NUMBER,
      direction: 'outgoing',
      customParameters: {},
    }),
  };
  return company;
}

// MARK: - Twilio

export const TWILIO_SID = `AC${'0'.repeat(32)}`;
const TWILIO_TOKEN = 'twilio_token_test';

export function twilio(): Company {
  const net = network(async (asked) => {
    const special = await company.instead(asked);
    if (special) return special;
    const path = asked.url.pathname.replace(`/2010-04-01/Accounts/${TWILIO_SID}`, '');
    if (path === '/IncomingPhoneNumbers.json') {
      return {
        body: {
          incoming_phone_numbers: company.numbers.map((phone_number) => ({
            phone_number,
            capabilities: { voice: true, sms: false },
          })),
        },
      };
    }
    if (path === '/Calls.json') {
      return { status: 201, body: { sid: company.callId(company.dials().length - 1), status: 'queued' } };
    }
    return { body: { status: 'completed' } };
  });
  const company: Company = {
    ...net,
    name: 'twilio',
    env: { TWILIO_ACCOUNT_SID: TWILIO_SID, TWILIO_AUTH_TOKEN: TWILIO_TOKEN },
    instead: () => null,
    numbers: [FROM_NUMBER],
    callId: (index = 0) => `CA${String(index).padStart(32, '0')}`,
    dials: () => net.requests.filter((asked) => asked.url.pathname.endsWith('/Calls.json')),
    dialled(index = 0) {
      const { body } = company.dials()[index]!;
      return {
        to: body.To,
        taskId: new URL(body.StatusCallback).searchParams.get('task')!,
        relayUrl: / url="([^"]+)"/.exec(body.Twiml)![1]!,
        eventsUrl: body.StatusCallback,
      };
    },
    hangUps: () =>
      net.requests
        .filter((asked) => asked.body?.Status === 'completed')
        .map((asked) => asked.url.pathname.split('/').at(-1)!.replace('.json', '')),
    refusal(kind) {
      const [status, code, message] = {
        invalid_number: [400, 21211, 'The phone number is not a valid phone number'] as const,
        account: [400, 20005, 'Account is not active'] as const,
        blocked: [400, 21215, 'Account not authorized to call this country'] as const,
      }[kind];
      return { status, body: { status, code, message, more_info: `https://www.twilio.com/docs/errors/${code}` } };
    },
    report(what, options = {}) {
      const target = new URL(options.url ?? company.dialled(options.index).eventsUrl);
      if (options.taskId) target.searchParams.set('task', options.taskId);
      const [status, sip] = {
        placed: ['initiated', undefined],
        answered: ['in-progress', undefined],
        completed: ['completed', '200'],
        busy: ['busy', '486'],
        no_answer: ['no-answer', '487'],
        declined: ['no-answer', '603'],
        invalid_number: ['failed', '404'],
        technical: ['failed', '503'],
      }[what] as [string, string | undefined];
      const form = new URLSearchParams({
        CallSid: options.callId ?? company.callId(options.index),
        AccountSid: TWILIO_SID,
        To: '+493012345678',
        CallStatus: status,
        ...(sip ? { SipResponseCode: sip, CallDuration: '30' } : {}),
        Timestamp: 'Fri, 25 Dec 2026 12:00:00 +0000',
      });
      const signature = signedByTwilio(target.href, form, options.forged ? 'another token' : TWILIO_TOKEN);
      return {
        url: pathOf(target.href),
        headers: {
          'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'x-twilio-signature': signature,
        },
        payload: form.toString(),
      };
    },
    setup: (callId = company.callId()) => ({
      type: 'setup',
      sessionId: 'VX00000000000000000000000000000000',
      accountSid: TWILIO_SID,
      callSid: callId,
      from: FROM_NUMBER,
      direction: 'outbound-api',
      customParameters: {},
    }),
  };
  return company;
}

// MARK: - The line

/** The connection a phone company opens when somebody has picked up. */
export class Line {
  readonly heard: any[] = [];
  readonly socket: WebSocket;
  /** With which status it was turned away, or that it was closed. */
  ended: number | 'closed' | null = null;

  constructor(app: App, relayUrl: string) {
    const { port } = app.fastify.server.address() as { port: number };
    this.socket = new WebSocket(`ws://127.0.0.1:${port}${pathOf(relayUrl)}`);
    this.socket.on('message', (data) => this.heard.push(JSON.parse(data.toString())));
    this.socket.on('unexpected-response', (_request, response) => {
      this.ended = response.statusCode ?? 0;
      response.resume();
    });
    this.socket.on('close', () => (this.ended ??= 'closed'));
    this.socket.on('error', () => {});
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.once('open', () => resolve());
      this.socket.once('close', () => reject(new Error('closed')));
      this.socket.once('unexpected-response', () => reject(new Error('turned away')));
    });
  }

  send(frame: object): void {
    this.socket.send(JSON.stringify(frame));
  }

  says(voicePrompt: string, last = true): void {
    this.send({ type: 'prompt', voicePrompt, lang: 'de', last });
  }

  /** The voice has said everything it was given. */
  voiceDone(): void {
    this.send({ type: 'info', name: 'agentSpeaking', value: 'on' });
    this.send({ type: 'info', name: 'agentSpeaking', value: 'off' });
  }

  /**
   * What the voice was given, turn by turn. A turn arrives in pieces: it is
   * here once its last piece is, so that nobody looks at half of it.
   */
  get spoken(): string[] {
    const turns: string[] = [];
    let turn = '';
    for (const frame of this.heard) {
      if (frame.type !== 'text') continue;
      turn += frame.token;
      if (!frame.last) continue;
      if (turn.trim()) turns.push(turn.trim());
      turn = '';
    }
    return turns;
  }

  close(): void {
    this.socket.close();
  }
}

// MARK: - Claude

/** What the API says when it cannot answer. */
export function refused(status: number): Response {
  return new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** One answer as the API streams it. */
export function streamed(words: string, stopReason = 'end_turn'): Response {
  const events: object[] = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    ...(words.match(/[\s\S]{1,9}/g) ?? []).map((text) => ({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    })),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 9 } },
    { type: 'message_stop' },
  ];
  const body = events
    .map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

/**
 * Claude for a whole call: answers on the phone from a list, lets every
 * request pass, and writes the same report about everything.
 */
export function claudeOnThePhone(answers: Array<string | Response>) {
  const live: any[] = [];
  const other: any[] = [];
  const fetchImpl = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const body = JSON.parse(String(args[1]?.body));
    if (body.stream) {
      live.push(body);
      const next = answers.shift() ?? '[silent]';
      return typeof next === 'string' ? streamed(next) : next;
    }
    other.push(body);
    const check = String(body.system).includes('You check requests');
    const said = check
      ? { verdict: 'ok' }
      : {
          summary: 'Tuesday, half past ten.',
          outcome: 'achieved',
          todo: 'Go there',
          todoWhen: 'Tuesday, 10:30',
          objected: false,
        };
    return new Response(
      JSON.stringify({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude',
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: JSON.stringify(said) }],
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { headers: { 'content-type': 'application/json' } },
    );
  };
  return { fetch: fetchImpl as typeof fetch, live, other };
}
