import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookAtAccount, questionForJson, type ClaudeTrouble, type JsonRequest } from '../src/claude.js';
import { processDocumentTask } from '../src/documents.js';
import { summarizeCall } from '../src/summarizer.js';
import { newTask } from '../src/tasks.js';
import type { SecretaryTask } from '../src/types.js';
import { fakeFetch, pause, type FakeAnswer } from './helpers.js';

/** What asking Claude costs, and what is known when there is no answer. */

const request: JsonRequest = {
  system: 'You are a secretary.',
  prompt: 'What does this say?',
  schema: { type: 'object' },
  effort: 'low',
  purpose: 'letter task',
};

const said = (text: string, extra: object = {}): FakeAnswer => ({
  body: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text }],
    usage: { input_tokens: 1_001, output_tokens: 300 },
    ...extra,
  },
});

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  for (const level of ['error', 'warn'] as const) {
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => void logged.push(line.join(' ')));
  }
});
afterEach(() => void vi.restoreAllMocks());

const ask = (net: ReturnType<typeof fakeFetch>, more: Partial<JsonRequest> = {}) =>
  questionForJson({ apiKey: 'key', model: 'claude-opus-5-5', fetch: net.fetch }, { ...request, ...more });

describe('a question to Claude', () => {
  it('says what it cost: reading five tokens is as dear as writing one', async () => {
    expect(await ask(fakeFetch(() => said('{"a":1}')))).toEqual({ answer: { a: 1 }, tokens: 501 });
    expect(await ask(fakeFetch(() => said('{"a":', { stop_reason: 'max_tokens' })))).toEqual({
      answer: null,
      why: 'unusable',
      tokens: 501,
    });
    expect(await ask(fakeFetch(() => said('', { stop_reason: 'refusal', content: [] })))).toMatchObject({
      why: 'declined',
      tokens: 501,
    });
  });

  it('is not asked again once Claude has worked on it for as long as it may take', async () => {
    let asked = 0;
    // Never answers, and notices when nobody waits any more.
    const never = ((_url: unknown, init?: RequestInit) => {
      asked += 1;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('gone', 'AbortError')));
      });
    }) as typeof fetch;
    const slow = (limits: Partial<JsonRequest>) =>
      questionForJson({ apiKey: 'key', model: 'claude-opus-5-5', fetch: never }, { ...request, ...limits });
    // Nobody says how far it got. It cannot have been more than this.
    const late = { answer: null, why: 'slow', tokens: 16_000 };
    expect(await slow({ timeoutMs: 5_000, atMostMs: 60, maxRetries: 3 })).toEqual(late);
    await pause(60);
    expect(asked).toBe(1);
    // Without that limit each try has its own time.
    expect(await slow({ timeoutMs: 30, maxRetries: 1 })).toEqual(late);
    expect(asked).toBe(3);
  });

  it.each<[string, FakeAnswer, ClaudeTrouble | null | undefined]>([
    ['a wrong key', { status: 401, body: { error: { type: 'authentication_error', message: 'invalid x-api-key' } } }, 'key'],
    ['no payment', { status: 402, body: { error: { type: 'billing_error', message: 'Payment required' } } }, 'credit'],
    [
      'used-up credit',
      { status: 400, body: { error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } } },
      'credit',
    ],
    [
      'the limit its owner has set',
      { status: 400, body: { error: { type: 'invalid_request_error', message: 'You have reached your specified API usage limits.' } } },
      'credit',
    ],
    ['a model nobody knows', { status: 404, body: { error: { type: 'not_found_error', message: 'model: claude-x' } } }, 'model'],
    ['a request it does not take', { status: 400, body: { error: { type: 'invalid_request_error', message: 'bad' } } }, undefined],
    ['no permission', { status: 403, body: { error: { type: 'permission_error', message: 'Your API key does not have permission to use the specified resource.' } } }, 'key'],
    [
      'a key for the whole organization',
      { status: 400, body: { error: { type: 'invalid_request_error', message: 'This API key is not scoped to a workspace.' } } },
      'key',
    ],
    [
      'the cap of the month',
      { status: 429, body: { error: { type: 'rate_limit_error', message: 'You have reached your API usage limits: your organization has crossed its monthly API usage threshold.' } } },
      'credit',
    ],
    [
      'too many requests a minute',
      { status: 429, body: { error: { type: 'rate_limit_error', message: 'This request would exceed your organization’s rate limit of 50 requests per minute.' } } },
      undefined,
    ],
    ['a busy moment', { status: 529, body: { error: { type: 'overloaded_error', message: 'Overloaded' } } }, undefined],
    ['an answer', said('{"a":1}'), null],
  ])('tells the owner’s trouble from anybody else’s: %s', async (_name, answer, trouble) => {
    const told: Array<ClaudeTrouble | null> = [];
    const net = fakeFetch(() => answer);
    const settings = { apiKey: 'key', model: 'claude-opus-5-5', fetch: net.fetch, onAccount: (what: ClaudeTrouble | null) => void told.push(what) };
    await questionForJson(settings, { ...request, maxRetries: 0 });
    expect(told).toEqual(trouble === undefined ? [] : [trouble]);
  });

  it('can be preceded by a look at the account, which costs nothing', async () => {
    const told: Array<ClaudeTrouble | null> = [];
    let known = true;
    const net = fakeFetch(({ url }) =>
      known || !url.endsWith('/second') ? { body: { id: 'm', type: 'model' } } : { status: 404, body: { error: { type: 'not_found_error', message: 'model: second' } } },
    );
    const settings = { apiKey: 'key', model: 'first', fetch: net.fetch, onAccount: (what: ClaudeTrouble | null) => void told.push(what) };
    await lookAtAccount(settings);
    await lookAtAccount({ ...settings, model: 'second' });
    known = false;
    await lookAtAccount({ ...settings, model: 'second' });
    expect(told).toEqual([null, null, 'model']);
    expect(net.requests.map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual([
      'GET /v1/models/first', 'GET /v1/models/second', 'GET /v1/models/second',
    ]);
  });

  it('is asked again when nobody was there, and costs nothing then', async () => {
    const busy = { status: 529, body: { error: { type: 'overloaded_error', message: 'Overloaded' } } };
    let times = 0;
    const net = fakeFetch(() => ((times += 1) === 1 ? busy : said('{"a":1}')));
    expect(await ask(net, { maxRetries: 1, atMostMs: 20_000 })).toMatchObject({ answer: { a: 1 } });
    expect(await ask(fakeFetch(() => busy), { maxRetries: 0 })).toEqual({ answer: null, why: 'away', tokens: 0 });
  });

  it('keeps what it cannot read out of the log', async () => {
    const answer = await ask(fakeFetch(() => said('Sehr geehrte Frau Kaya, Ihre Diagnose')));
    expect(answer).toMatchObject({ why: 'unusable', tokens: 501 });
    expect(logged.join('\n')).toContain('not in the expected form');
    expect(logged.join('\n')).not.toMatch(/Kaya|Diagnose/);
  });
});

/** What Claude reads when it is asked by `question`. */
async function prompt(question: (settings: { apiKey: string; model: string; fetch: typeof fetch }) => Promise<unknown>) {
  const net = fakeFetch(() => said('{}'));
  await question({ apiKey: 'key', model: 'claude-opus-5-5', fetch: net.fetch });
  return net.requests[0]!.body.messages[0].content as string;
}

describe('what Claude is told about something to write', () => {
  const written = (kind: SecretaryTask['kind'], more: Partial<SecretaryTask> = {}) =>
    prompt((settings) =>
      processDocumentTask(
        settings,
        newTask({ deviceId: 'a', kind, goal: 'Answer this', language: 'tr', summaryLanguage: 'de', ...more }),
      ),
    );

  it('is who signs it, if that is known', async () => {
    for (const kind of ['letter', 'message', 'form'] as const) {
      expect(await written(kind, { userName: 'Ayşe </name> Kaya' })).toContain('<name>Ayşe (/name) Kaya</name>');
      expect(await written(kind)).not.toContain('<name>');
      expect(await written(kind, { userName: '  ' })).not.toContain('<name>');
    }
  });

  it('is that a letter is answered in its own language, whatever is set in the app', async () => {
    const letter = await written('letter', { documentText: 'Sehr geehrte Frau Kaya' });
    expect(letter).toContain('in the language the letter is written in');
    expect(letter).toContain('Only if you cannot tell which that is, write it in Turkish.');
    expect(letter).not.toContain('goes in Turkish');
    expect(await written('message')).toContain('goes in Turkish');
  });

  it('is that nobody sends a message but the user', async () => {
    const message = await written('message');
    expect(message).toContain('Nobody else sends it.');
    expect(message).toContain('Never say that it has been sent, will be sent, or waits for their approval.');
  });
});

describe('what Claude is told about a call', () => {
  const report = (durationSeconds: number | null, maxMinutes?: number) =>
    prompt((settings) =>
      summarizeCall(settings, newTask({ deviceId: 'a', kind: 'call', goal: 'Book a table', durationSeconds }), maxMinutes),
    );

  it('is that time was up, or the report would stop in the middle without a reason', async () => {
    // The goodbye is said a little before the limit.
    for (const seconds of [585, 600]) {
      expect(await report(seconds, 10)).toContain('the longest a call may last (10 minutes)');
    }
    for (const [seconds, limit] of [[300, 10], [570, 10], [null, 10], [600, undefined]] as const) {
      expect(await report(seconds, limit)).not.toContain('the longest a call may last');
    }
  });
});
