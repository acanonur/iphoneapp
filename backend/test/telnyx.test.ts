import { describe, expect, it } from 'vitest';
import type { TelnyxConfig } from '../src/config.js';
import { TaskStore } from '../src/db.js';
import { TelnyxLine, prepareTelnyx, telnyxPublicKey } from '../src/providers/telnyx.js';
import { NotPlaced, type Delivery, type DialRequest } from '../src/relay/line.js';
import { FROM_NUMBER, TELNYX_PUBLIC_KEY, signTelnyx, telnyx } from './phone.js';

const CONFIG: TelnyxConfig = {
  apiKey: 'KEY_telnyx_test',
  publicKey: TELNYX_PUBLIC_KEY,
  connectionId: '',
  fromNumber: '',
  voices: {},
};

const REQUEST: DialRequest = {
  taskId: '1c0c5a2e-7a0b-4f0e-9d2b-111111111111',
  to: '+493012345678',
  language: 'de',
  relayUrl: 'wss://yaver.example.com/relay/secret',
  eventsUrl: 'https://yaver.example.com/webhooks/telnyx/secret',
  ringSeconds: 45,
  maxSeconds: 600,
};

function lineTo(company = telnyx(), config: Partial<TelnyxConfig> = {}) {
  const line = new TelnyxLine({ ...CONFIG, ...config }, { fetch: company.fetch });
  line.use({ connectionId: 'application-1', fromNumber: FROM_NUMBER });
  return { line, company };
}

describe('asking Telnyx for a call', () => {
  it('says whom to ring, from where, for how long, and where the conversation takes place', async () => {
    const { line, company } = lineTo();
    expect(await line.dial(REQUEST)).toBe(company.callId());
    const [asked] = company.dials();
    expect(asked!.url.href).toBe('https://api.telnyx.com/v2/calls');
    expect(asked!.headers.get('authorization')).toBe('Bearer KEY_telnyx_test');
    expect(asked!.body).toEqual({
      connection_id: 'application-1',
      to: '+493012345678',
      from: FROM_NUMBER,
      timeout_secs: 45,
      retry_on_timeout: false,
      time_limit_secs: 600,
      client_state: Buffer.from(REQUEST.taskId).toString('base64'),
      command_id: REQUEST.taskId,
      webhook_url: REQUEST.eventsUrl,
      webhook_url_method: 'POST',
      conversation_relay_config: {
        url: REQUEST.relayUrl,
        language: 'de',
        voice: 'Azure.de-DE-SeraphinaMultilingualNeural',
        interruptible: 'speech',
        events: ['speaker-events', 'tokens-played'],
        transcription_engine: 'Deepgram',
        transcription_engine_config: {
          transcription_model: 'deepgram/flux-multi',
          language: 'de',
          interim_results: true,
        },
      },
    });
    // Nobody is ever recorded.
    expect(asked!.raw).not.toMatch(/record/i);
  });

  it('listens to Turkish sentence by sentence, with a voice that can be chosen', async () => {
    const { line, company } = lineTo(telnyx(), { voices: { tr: 'Azure.tr-TR-AhmetNeural' } });
    await line.dial({ ...REQUEST, language: 'tr', to: '+902121234567' });
    expect(company.dials()[0]!.body.conversation_relay_config).toMatchObject({
      language: 'tr',
      voice: 'Azure.tr-TR-AhmetNeural',
      transcription_engine: 'Google',
    });
    expect(['de', 'en', 'tr'].map((language) => line.sentencesOnly(language as 'de'))).toEqual([false, false, true]);
  });

  it('never asks for less than the shortest time limit Telnyx knows', async () => {
    const { line, company } = lineTo();
    await line.dial({ ...REQUEST, maxSeconds: 30 });
    expect(company.dials()[0]!.body.time_limit_secs).toBe(60);
  });

  it.each([
    // status, error, what it means for the user
    [422, { code: '10016', source: { pointer: '/to' } }, 'invalid_number'],
    [422, { code: '10002', source: { pointer: '/to' } }, 'invalid_number'],
    [422, { code: '10016', source: { pointer: '/from' } }, 'provider_account'],
    [402, { code: '20100', title: 'Insufficient Funds' }, 'provider_account'],
    [403, { code: '10010', detail: 'Dialed number is not included in whitelisted countries D13' }, 'blocked'],
    [403, { code: '10010', detail: 'Account is not verified D60' }, 'provider_account'],
    [403, { code: '10010', title: 'Authorization failed' }, 'provider_account'],
    [401, { code: '10009' }, 'provider_account'],
    [429, { code: '90041', title: 'Too many calls' }, 'provider_account'],
    [500, { code: '10007', title: 'Unexpected error' }, 'provider_error'],
  ])('understands a refusal: %i %o → %s', async (status, error, code) => {
    const { line, company } = lineTo();
    company.instead = () => ({ status, body: { errors: [error] } });
    const refused = await line.dial(REQUEST).catch((reason: unknown) => reason);
    expect(refused).toBeInstanceOf(NotPlaced);
    expect((refused as NotPlaced).code).toBe(code);
    expect((refused as NotPlaced).message).toContain(error.code);
  });

  it('tells a network that is down from a refusal', async () => {
    const line = new TelnyxLine(CONFIG, {
      fetch: () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })),
    });
    line.use({ connectionId: 'a', fromNumber: FROM_NUMBER });
    const failed = await line.dial(REQUEST).catch((reason: unknown) => reason);
    expect(failed).not.toBeInstanceOf(NotPlaced);
    expect(String(failed)).toContain('ENOTFOUND');
  });

  it('does not mind hanging up on a call that is over', async () => {
    const { line, company } = lineTo();
    await line.hangUp('v3:abc+/=');
    expect(company.requests[0]!.url.pathname).toBe('/v2/calls/v3%3Aabc%2B%2F%3D/actions/hangup');
    company.instead = () => ({ status: 422, body: { errors: [{ code: '90018', title: 'Call has already ended' }] } });
    await line.hangUp('v3:x');
    company.instead = () => ({ status: 404, body: { errors: [{ code: '10005' }] } });
    await line.hangUp('v3:x');
    // Any other answer: the call may still be going on.
    company.instead = () => ({ status: 422, body: { errors: [{ code: '90034', title: 'Not answered yet' }] } });
    await expect(line.hangUp('v3:x')).rejects.toThrow('90034');
  });
});

describe('what Telnyx reports', () => {
  const NOW = Date.parse('2026-12-25T12:00:00Z');

  function delivery(data: object, change: Partial<Delivery> = {}): Delivery {
    const body = JSON.stringify({ data });
    const timestamp = String(NOW / 1000);
    return {
      url: REQUEST.eventsUrl,
      headers: { 'telnyx-timestamp': timestamp, 'telnyx-signature-ed25519': signTelnyx(body, timestamp) },
      body: Buffer.from(body),
      now: NOW,
      ...change,
    };
  }

  const hangup = (payload: object) =>
    delivery({
      event_type: 'call.hangup',
      payload: { call_control_id: 'v3:x', client_state: Buffer.from('task-1').toString('base64'), ...payload },
    });

  it.each([
    [{ hangup_cause: 'normal_clearing', sip_hangup_cause: '200' }, null],
    [{ hangup_cause: 'time_limit' }, null],
    [{ hangup_cause: 'user_busy', sip_hangup_cause: '486' }, 'busy'],
    [{ hangup_cause: 'timeout', sip_hangup_cause: 'unspecified' }, 'no_answer'],
    [{ hangup_cause: 'no_answer' }, 'no_answer'],
    [{ hangup_cause: 'originator_cancel' }, 'no_answer'],
    [{ hangup_cause: 'call_rejected', sip_hangup_cause: '603' }, 'declined'],
    [{ hangup_cause: 'call_rejected', sip_hangup_cause: '403' }, 'blocked'],
    [{ hangup_cause: 'not_found', sip_hangup_cause: '404' }, 'invalid_number'],
    [{ hangup_cause: 'unspecified', sip_hangup_cause: '503' }, 'technical'],
    [{ hangup_cause: 'unspecified', sip_hangup_cause: '480' }, 'no_answer'],
    [{}, 'provider_error'],
  ])('knows why a call ended: %o → %s', (payload, errorCode) => {
    const { line } = lineTo();
    expect(line.read(hangup(payload))).toMatchObject({
      callId: 'v3:x',
      taskId: 'task-1',
      event: { type: 'over', ending: { errorCode } },
    });
  });

  it('reads that somebody has picked up, and skips what does not matter', () => {
    const { line } = lineTo();
    const payload = { call_control_id: 'v3:x', client_state: Buffer.from('task-1').toString('base64') };
    expect(line.read(delivery({ event_type: 'call.answered', payload }))).toEqual({
      callId: 'v3:x',
      taskId: 'task-1',
      event: { type: 'answered' },
    });
    expect(line.read(delivery({ event_type: 'call.initiated', payload }))).toEqual({
      callId: 'v3:x',
      taskId: 'task-1',
      event: { type: 'placed' },
    });
    // Somebody calls the number: no call of this server's.
    const incoming = { call_control_id: 'v3:y', client_state: null, direction: 'incoming' };
    expect(line.read(delivery({ event_type: 'call.initiated', payload: incoming }))).toBeNull();
    expect(line.read(delivery({ event_type: 'call.speak.ended', payload }))).toBeNull();
    expect(line.read(delivery({ event_type: 'call.answered' }))).toBeNull();
  });

  it('believes only what Telnyx has signed, just now', () => {
    const { line } = lineTo();
    const genuine = hangup({ hangup_cause: 'normal_clearing' });
    const read = (change: Partial<Delivery>) => line.read({ ...genuine, ...change });
    expect(read({})).not.toBe('not_authentic');
    expect(read({ body: Buffer.concat([genuine.body, Buffer.from(' ')]) })).toBe('not_authentic');
    expect(read({ headers: {} })).toBe('not_authentic');
    expect(read({ headers: { ...genuine.headers, 'telnyx-timestamp': 'soon' } })).toBe('not_authentic');
    expect(read({ now: NOW + 299_000 })).not.toBe('not_authentic');
    expect(read({ now: NOW + 301_000 })).toBe('not_authentic');
    expect(read({ now: NOW - 301_000 })).toBe('not_authentic');
    // Somebody else's key, or none at all.
    const other = lineTo(telnyx(), { publicKey: Buffer.alloc(32, 7).toString('base64') });
    expect(other.line.read(genuine)).toBe('not_authentic');
    expect(lineTo(telnyx(), { publicKey: '' }).line.read(genuine)).toBe('not_authentic');
  });

  it('knows a public key when it sees one', () => {
    expect(telnyxPublicKey(` ${TELNYX_PUBLIC_KEY}\n`)).not.toBeNull();
    for (const wrong of ['', 'abc', TELNYX_PUBLIC_KEY.slice(4), 'KEY_telnyx_test']) {
      expect(telnyxPublicKey(wrong)).toBeNull();
    }
  });
});

describe('a Telnyx account that has just been opened', () => {
  const EVENTS = REQUEST.eventsUrl;
  const setUp = (
    company: ReturnType<typeof telnyx>,
    {
      store = new TaskStore(':memory:'),
      config = {},
      prefixes = ['+49'],
      eventsUrl = EVENTS,
      said = [] as string[],
    } = {},
  ) =>
    prepareTelnyx({ ...CONFIG, ...config }, store, {
      fetch: company.fetch,
      eventsUrl,
      allowedCountryPrefixes: prefixes,
      say: (line) => said.push(line),
    });

  it('gets what a call needs there, with brakes on the bill', async () => {
    const company = telnyx();
    expect(await setUp(company)).toEqual({ ready: true, connectionId: 'application-1', fromNumber: FROM_NUMBER });
    expect(company.profiles).toEqual([
      {
        id: 'profile-1',
        name: 'Yaver',
        traffic_type: 'conversational',
        service_plan: 'global',
        enabled: true,
        whitelisted_destinations: ['DE'],
        max_destination_rate: 0.5,
        daily_spend_limit: '20.00',
        daily_spend_limit_enabled: true,
      },
    ]);
    expect(company.applications).toEqual([
      {
        id: 'application-1',
        application_name: 'Yaver',
        webhook_event_url: EVENTS,
        active: true,
        outbound: { outbound_voice_profile_id: 'profile-1' },
        anchorsite_override: 'Amsterdam, Netherlands',
        webhook_api_version: '2',
        redact_dtmf_debug_logging: true,
      },
    ]);
  });

  it('is left alone at the next start, and brought up to date when something changed', async () => {
    const company = telnyx();
    const store = new TaskStore(':memory:');
    await setUp(company, { store });
    const changes = () => company.requests.filter((asked) => asked.method !== 'GET').length;
    const before = changes();
    await setUp(company, { store });
    expect(changes()).toBe(before);

    // What the owner has changed in the portal stays.
    company.profiles[0].daily_spend_limit = '5.00';
    company.profiles[0].whitelisted_destinations.push('AT');
    await setUp(company, { store, prefixes: ['+49', '+90'], eventsUrl: `${EVENTS}2` });
    expect(company.profiles[0]).toMatchObject({
      daily_spend_limit: '5.00',
      whitelisted_destinations: ['DE', 'AT', 'TR'],
    });
    expect(company.applications).toHaveLength(1);
    expect(company.applications[0]).toMatchObject({
      webhook_event_url: `${EVENTS}2`,
      anchorsite_override: 'Amsterdam, Netherlands',
    });
  });

  it('does not touch what is not its own', async () => {
    const company = telnyx();
    company.profiles.push({ id: 'theirs', name: 'Yaver old', whitelisted_destinations: ['US'] });
    company.applications.push({ id: 'theirs', application_name: 'Yaver test', active: true });
    expect(await setUp(company)).toMatchObject({ connectionId: 'application-2' });
    expect(company.profiles[0].whitelisted_destinations).toEqual(['US']);
    expect(company.applications[0]).not.toHaveProperty('webhook_event_url');
  });

  it('uses an application the owner has made', async () => {
    const company = telnyx();
    expect(await setUp(company, { config: { connectionId: '42' } })).toMatchObject({ connectionId: '42' });
    expect(company.applications).toEqual([]);
  });

  it('says what is missing in words that help', async () => {
    const company = telnyx();
    expect(await setUp(company, { config: { publicKey: 'x' } })).toMatchObject({ problem: 'no_public_key' });
    expect(company.requests).toEqual([]);
    company.numbers = [];
    expect(await setUp(company)).toMatchObject({ problem: 'no_number' });
    company.numbers = [FROM_NUMBER];
    const wrong = await setUp(company, { config: { fromNumber: '+4930999' } });
    expect(wrong).toMatchObject({ problem: 'number_not_there', detail: expect.stringContaining(FROM_NUMBER) });
    company.instead = () => ({ status: 401, body: { errors: [{ code: '10009', title: 'Authentication failed' }] } });
    expect(await setUp(company)).toMatchObject({ problem: 'key_refused' });
    company.instead = () => ({ status: 503 });
    expect(await setUp(company)).toMatchObject({ problem: 'unreachable' });
  });

  it('admits which country it does not know', async () => {
    const company = telnyx();
    const said: string[] = [];
    await setUp(company, { prefixes: ['+49', '+81'], said });
    expect(said.join()).toContain('+81');
    expect(company.profiles[0].whitelisted_destinations).toEqual(['DE']);
  });
});
