import { describe, expect, it } from 'vitest';
import type { TwilioConfig } from '../src/config.js';
import { TaskStore } from '../src/db.js';
import { TwilioLine, prepareTwilio, signedByTwilio } from '../src/providers/twilio.js';
import { NotPlaced, type Delivery, type DialRequest } from '../src/relay/line.js';
import { FROM_NUMBER, TWILIO_SID, twilio } from './phone.js';

const CONFIG: TwilioConfig = {
  accountSid: TWILIO_SID,
  authToken: 'twilio_token_test',
  fromNumber: '',
  voices: {},
};

const REQUEST: DialRequest = {
  taskId: 'task-1',
  to: '+493012345678',
  language: 'de',
  relayUrl: 'wss://yaver.example.com/relay/secret',
  eventsUrl: 'https://yaver.example.com/webhooks/twilio/secret',
  ringSeconds: 45,
  maxSeconds: 600,
};

function lineTo(company = twilio(), config: Partial<TwilioConfig> = {}) {
  const line = new TwilioLine({ ...CONFIG, ...config }, { fetch: company.fetch });
  line.use({ fromNumber: FROM_NUMBER });
  return { line, company };
}

describe('asking Twilio for a call', () => {
  it('says whom to ring, from where, for how long, and where the conversation takes place', async () => {
    const { line, company } = lineTo();
    expect(await line.dial(REQUEST)).toBe(company.callId());
    const [asked] = company.dials();
    expect(asked!.url.href).toBe(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_SID}/Calls.json`);
    expect(asked!.headers.get('authorization')).toBe(
      `Basic ${Buffer.from(`${TWILIO_SID}:twilio_token_test`).toString('base64')}`,
    );
    expect(new URLSearchParams(asked!.raw).getAll('StatusCallbackEvent')).toEqual([
      'initiated',
      'answered',
      'completed',
    ]);
    const { Twiml, ...fields } = asked!.body;
    expect(fields).toEqual({
      To: '+493012345678',
      From: FROM_NUMBER,
      Timeout: '45',
      TimeLimit: '600',
      StatusCallback: `${REQUEST.eventsUrl}?task=task-1`,
      StatusCallbackMethod: 'POST',
      StatusCallbackEvent: 'completed',
    });
    expect(Twiml).toBe(
      '<Response><Connect><ConversationRelay url="wss://yaver.example.com/relay/secret" language="de-DE" ' +
        'partialPrompts="true" turnDetection="true" interruptible="speech" interruptSensitivity="medium" ' +
        'ignoreBackchannel="true" reportInputDuringAgentSpeech="speech" events="speaker-events tokens-played" ' +
        'elevenlabsTextNormalization="on" profanityFilter="false"/></Connect></Response>',
    );
    expect(asked!.raw).not.toMatch(/record/i);
  });

  it.each([
    ['tr', '+902121234567', 'tr-TR'],
    ['en', '+442071234567', 'en-GB'],
    ['en', '+493012345678', 'en-GB'],
    ['en', '+12125550123', 'en-US'],
  ] as const)('speaks %s to %s as %s', async (language, to, locale) => {
    const { line, company } = lineTo();
    await line.dial({ ...REQUEST, language, to });
    expect(company.dials()[0]!.body.Twiml).toContain(` language="${locale}"`);
  });

  it('takes another voice, and lets nothing out of its quotes', async () => {
    const { line, company } = lineTo(twilio(), {
      voices: { de: 'Google/de-DE-Chirp3-HD-Aoede', tr: 'abc"><Record/>' },
    });
    await line.dial(REQUEST);
    expect(company.dials()[0]!.body.Twiml).toContain('ttsProvider="Google" voice="de-DE-Chirp3-HD-Aoede"');
    await line.dial({ ...REQUEST, language: 'tr' });
    expect(company.dials()[1]!.body.Twiml).toContain('ttsProvider="abc&quot;&gt;&lt;Record" voice="&gt;"');
    expect(company.dials()[1]!.body.Twiml).not.toContain('<Record');
  });

  it.each([
    [400, 21211, 'invalid_number'],
    [400, 21214, 'invalid_number'],
    [400, 21215, 'blocked'],
    [400, 21216, 'blocked'],
    [400, 21219, 'provider_account'],
    [400, 20005, 'provider_account'],
    [429, 20429, 'provider_account'],
    [401, 20003, 'provider_account'],
    [402, null, 'provider_account'],
    [400, 21205, 'provider_error'],
    [500, null, 'provider_error'],
  ])('understands a refusal: %i %s → %s', async (status, code, meaning) => {
    const { line, company } = lineTo();
    company.instead = () => ({ status, body: { code, message: 'No' } });
    const refused = await line.dial(REQUEST).catch((reason: unknown) => reason);
    expect(refused).toBeInstanceOf(NotPlaced);
    expect((refused as NotPlaced).code).toBe(meaning);
  });

  it('does not mind hanging up on a call that is over', async () => {
    const { line, company } = lineTo();
    await line.hangUp('CA1');
    expect(company.requests[0]!.url.pathname).toMatch(/\/Calls\/CA1\.json$/);
    expect(company.requests[0]!.body).toEqual({ Status: 'completed' });
    company.instead = () => ({ status: 400, body: { code: 21220, message: 'Call is not in-progress' } });
    await line.hangUp('CA1');
    company.instead = () => ({ status: 500 });
    await expect(line.hangUp('CA1')).rejects.toThrow('500');
  });
});

describe('what Twilio reports', () => {
  /** Computed with Twilio's own library (twilio 9.14.1 for Python). */
  const SIGNED = {
    form: {
      CallSid: 'CA00000000000000000000000000000001',
      CallStatus: 'no-answer',
      SipResponseCode: '603',
      To: '+493012345678',
      CallerName: 'Praxis am Park & Söhne',
      Empty: '',
    },
    plain: 'eSdgy0H3eXaNFFzYtq90C2D8QnA=',
    withPort: 'dSzY1KBZxv4EnABhteVERLGWHhY=',
    otherPort: 'bRXH2nTA06xoTUT/wRzFcdZ5NiQ=',
  };
  const URL_GIVEN = 'https://yaver.example.com/webhooks/twilio/abc?task=0f2a';

  it('is signed the way Twilio’s own library signs', () => {
    const form = new URLSearchParams(SIGNED.form);
    expect(signedByTwilio(URL_GIVEN, form, CONFIG.authToken)).toBe(SIGNED.plain);
  });

  it('is believed with the port in the signature or without, and not otherwise', () => {
    const { line } = lineTo();
    const read = (signature: string, change: Partial<Delivery> = {}) =>
      line.read({
        url: URL_GIVEN,
        headers: { 'x-twilio-signature': signature },
        body: Buffer.from(new URLSearchParams(SIGNED.form).toString()),
        ...change,
      });
    const report = {
      callId: SIGNED.form.CallSid,
      taskId: '0f2a',
      event: { type: 'over', ending: { errorCode: 'declined', detail: 'Twilio: no-answer (603)' } },
    };
    expect(read(SIGNED.plain)).toEqual(report);
    expect(read(SIGNED.withPort)).toEqual(report);
    expect(read(SIGNED.otherPort)).toBe('not_authentic');
    expect(read(SIGNED.otherPort, { url: URL_GIVEN.replace('.com/', '.com:8443/') })).toEqual(report);
    expect(read(SIGNED.plain, { url: `${URL_GIVEN}&x=1` })).toBe('not_authentic');
    expect(read(SIGNED.plain, { body: Buffer.from('CallStatus=completed') })).toBe('not_authentic');
    expect(read('')).toBe('not_authentic');
    expect(read('', { headers: {} })).toBe('not_authentic');
    expect(lineTo(twilio(), { authToken: 'another' }).line.read({
      url: URL_GIVEN,
      headers: { 'x-twilio-signature': SIGNED.plain },
      body: Buffer.from(new URLSearchParams(SIGNED.form).toString()),
    })).toBe('not_authentic');
  });

  it.each([
    [{ CallStatus: 'completed', SipResponseCode: '200' }, null],
    [{ CallStatus: 'busy', SipResponseCode: '486' }, 'busy'],
    [{ CallStatus: 'no-answer', SipResponseCode: '487' }, 'no_answer'],
    [{ CallStatus: 'no-answer' }, 'no_answer'],
    [{ CallStatus: 'no-answer', SipResponseCode: '603' }, 'declined'],
    [{ CallStatus: 'canceled' }, 'no_answer'],
    [{ CallStatus: 'failed', SipResponseCode: '404' }, 'invalid_number'],
    [{ CallStatus: 'failed', SipResponseCode: '503' }, 'technical'],
    [{ CallStatus: 'failed', SipResponseCode: '200' }, 'technical'],
    [{ CallStatus: 'failed' }, 'invalid_number'],
  ])('knows why a call ended: %o → %s', (fields, errorCode) => {
    const { line } = lineTo();
    const form = new URLSearchParams({ CallSid: 'CA1', ...(fields as Record<string, string>) });
    expect(
      line.read({
        url: URL_GIVEN,
        headers: { 'x-twilio-signature': signedByTwilio(URL_GIVEN, form, CONFIG.authToken) },
        body: Buffer.from(form.toString()),
      }),
    ).toMatchObject({ callId: 'CA1', event: { type: 'over', ending: { errorCode } } });
  });

  it('reads that somebody has picked up, and skips what does not matter', () => {
    const { line } = lineTo();
    const read = (CallStatus: string) => {
      const form = new URLSearchParams({ CallSid: 'CA1', CallStatus });
      return line.read({
        url: URL_GIVEN,
        headers: { 'x-twilio-signature': signedByTwilio(URL_GIVEN, form, CONFIG.authToken) },
        body: Buffer.from(form.toString()),
      });
    };
    expect(read('in-progress')).toEqual({ callId: 'CA1', taskId: '0f2a', event: { type: 'answered' } });
    expect(read('initiated')).toEqual({ callId: 'CA1', taskId: '0f2a', event: { type: 'placed' } });
    expect(read('queued')).toBeNull();
  });
});

describe('a Twilio account that has just been opened', () => {
  const setUp = (company: ReturnType<typeof twilio>, config: Partial<TwilioConfig> = {}, store = new TaskStore(':memory:')) =>
    prepareTwilio({ ...CONFIG, ...config }, store, { fetch: company.fetch });

  it('is asked for its number, and for nothing else', async () => {
    const company = twilio();
    expect(await setUp(company)).toEqual({ ready: true, fromNumber: FROM_NUMBER });
    expect(company.requests.map((asked) => `${asked.method} ${asked.url.pathname}`)).toEqual([
      `GET /2010-04-01/Accounts/${TWILIO_SID}/IncomingPhoneNumbers.json`,
    ]);
  });

  it('does not take a number that only sends messages', async () => {
    const company = twilio();
    company.instead = () => ({
      body: {
        incoming_phone_numbers: [
          { phone_number: '+4915555', capabilities: { voice: false, sms: true } },
          { phone_number: FROM_NUMBER, capabilities: { voice: true } },
        ],
      },
    });
    expect(await setUp(company)).toMatchObject({ fromNumber: FROM_NUMBER });
  });

  it('says what is missing in words that help', async () => {
    const company = twilio();
    company.numbers = [];
    expect(await setUp(company)).toMatchObject({ problem: 'no_number' });
    company.numbers = [FROM_NUMBER, '+4930555001'];
    expect(await setUp(company)).toMatchObject({ problem: 'several_numbers' });
    expect(await setUp(company, { fromNumber: '+4930555001' })).toMatchObject({ fromNumber: '+4930555001' });
    company.instead = () => ({ status: 401, body: { code: 20003, message: 'Authenticate' } });
    expect(await setUp(company)).toMatchObject({ problem: 'key_refused' });
    company.instead = () => ({ status: 503 });
    expect(await setUp(company)).toMatchObject({ problem: 'unreachable' });
  });
});
