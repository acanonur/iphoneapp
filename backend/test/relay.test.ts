import { mkdtempSync, rmSync } from 'node:fs';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type App, type AppOptions } from '../src/app.js';
import { RELAY_PATH } from '../src/relay/calls.js';
import type { Timings } from '../src/relay/conversation.js';
import { DEVICE, pause, testConfig, until } from './helpers.js';
import {
  FROM_NUMBER,
  Line,
  PUBLIC_URL,
  claudeOnThePhone,
  refused,
  streamed,
  telnyx,
  twilio,
  type Company,
} from './phone.js';

/**
 * Whole calls through the relays of Telnyx and Twilio: the app asks for one,
 * a stand-in for the phone company takes it, connects to this server over a
 * real WebSocket, and a stand-in for Claude does the talking.
 */

/** Everything a hundred times faster than on a real phone. */
const FAST: Partial<Timings> = {
  greetingMs: 25,
  greetingAtMostMs: 100,
  firstLookMs: 15,
  graceMs: 3,
  againMs: 5,
  silenceMs: 2_000,
  goodbyeMs: 15,
  liveEveryMs: 2,
  perCharMs: 0.2,
  voiceStartMs: 5,
};

let app: App | null = null;
let folder: string | null = null;

afterEach(async () => {
  await app?.fastify.close();
  app = null;
  if (folder) rmSync(folder, { recursive: true, force: true });
  folder = null;
  vi.restoreAllMocks();
});

/** A file for what the server keeps, for tests that start it twice. */
function onDisk(): { DB_PATH: string } {
  folder ??= mkdtempSync(join(tmpdir(), 'yaver-relay-'));
  return { DB_PATH: join(folder, 'yaver.db') };
}

const NUMBER = '+493012345678';
const callBody = {
  goal: 'Book a check-up for next week, in the morning',
  phoneNumber: NUMBER,
  language: 'de',
  summaryLanguage: 'tr',
  userName: 'Ayşe Kaya',
};
const OPENING =
  'Guten Tag! Hier spricht ein KI-Assistent, der im Auftrag von Ayşe Kaya anruft. Das Gespräch wird automatisch mitgeschrieben.';

/** A server of one's own with this phone company, listening on a real port. */
async function server(
  company: Company,
  answers: Array<string | Response> = [],
  { env = {}, options = {} }: { env?: NodeJS.ProcessEnv; options?: AppOptions } = {},
) {
  const said: string[] = [];
  const claude = claudeOnThePhone(answers);
  const built = buildApp(
    testConfig({
      CALL_PROVIDER: company.name,
      PUBLIC_BASE_URL: PUBLIC_URL,
      ANTHROPIC_API_KEY: 'key_claude_test',
      REQUIRE_KEY: 'never',
      ...company.env,
      ...env,
    }),
    {
      phoneFetch: company.fetch,
      claudeFetch: claude.fetch,
      relayTimings: FAST,
      relayReasonAtMostMs: 400,
      announce: (line) => said.push(line),
      ...options,
    },
  );
  app = built;
  await built.fastify.listen({ port: 0, host: '127.0.0.1' });
  const api = (method: 'GET' | 'POST', url: string, payload?: object) =>
    built.fastify.inject({ method, url, headers: DEVICE, ...(payload ? { payload } : {}) });
  return {
    app: built,
    claude,
    said,
    api,
    order: async (body: object = {}) => (await api('POST', '/api/tasks', { ...callBody, ...body })).json(),
    task: (id: string) => built.store.get(id)!,
    report: (...details: Parameters<Company['report']>) =>
      built.fastify.inject({ method: 'POST', ...company.report(...details) }),
    /** The company opens its connection and says which call it is about. */
    async pickUp(index = 0): Promise<Line> {
      const line = new Line(built, company.dialled(index).relayUrl);
      await line.open();
      line.send(company.setup(company.callId(index)));
      return line;
    },
    over: (id: string) =>
      until(() => {
        const task = built.store.get(id);
        return task && ['completed', 'failed'].includes(task.status) ? task : null;
      }),
  };
}

/** Everything there is, set up: the way it is after the first minute. */
async function ready(...details: Parameters<typeof server>) {
  const built = await server(...details);
  expect(await built.app.setUpPhone()).toMatchObject({ ready: true, fromNumber: FROM_NUMBER });
  return built;
}

describe.each([
  ['Telnyx', telnyx],
  ['Twilio', twilio],
])('a call through %s', (_name, company) => {
  it('is placed, held and written down, and then there is a report', async () => {
    const phone = company();
    const { app: built, claude, order, task, report, pickUp, over, said } = await ready(phone, [
      'Ich möchte einen Termin zur Kontrolle vereinbaren, gern nächste Woche am Vormittag.',
      'Dienstag um halb elf passt sehr gut.',
      '[end] Dienstag um halb elf also. Vielen Dank. Auf Wiederhören!',
    ]);
    const { id, status } = await order();
    expect(status).toBe('dialing');
    // The window says that a phone is ringing, and not only that it is over.
    expect(said.filter((line) => line.includes(NUMBER))).toEqual([`Calling ${NUMBER}`]);
    const dialled = phone.dialled();
    expect(dialled).toMatchObject({ to: NUMBER, taskId: id });
    expect(dialled.relayUrl).toMatch(/^wss:\/\/yaver\.example\.com\/relay\/[\w-]{43}$/);
    expect(dialled.eventsUrl).toContain(`${PUBLIC_URL}/webhooks/${phone.name}/${built.webhookSecret}`);

    expect((await report('answered')).statusCode).toBe(204);
    expect(task(id).status).toBe('in_progress');
    const line = await pickUp();
    line.says('Praxis Doktor', false);
    line.says('Praxis Doktor Müller, guten Tag.');
    await until(() => line.spoken.length === 1);
    expect(line.spoken[0]).toBe(
      `${OPENING} Ich möchte einen Termin zur Kontrolle vereinbaren, gern nächste Woche am Vormittag.`,
    );
    // The words of the other side can be read while they are being said.
    line.voiceDone();
    line.says('Einen Moment, Dienstag um', false);
    await until(() => task(id).lines.at(-1)?.text === 'Einen Moment, Dienstag um');
    line.says('Einen Moment, Dienstag um halb elf wäre frei.');
    await until(() => line.spoken.length === 2);
    line.voiceDone();
    line.says('Dann trage ich das ein.');
    await until(() => line.spoken.length === 3);
    line.voiceDone();

    const finished = await over(id);
    expect(finished).toMatchObject({ status: 'completed', errorCode: null, simulated: false });
    expect(finished.lines.map((entry) => entry.role)).toEqual([
      'other', 'assistant', 'other', 'assistant', 'other', 'assistant',
    ]);
    // It is on its way to them while the task is being closed here.
    await until(() => line.heard.at(-1)?.type === 'end');
    await until(() => phone.hangUps().includes(phone.callId()));
    expect((await report('completed')).statusCode).toBe(204);
    expect(said.filter((line) => line.startsWith('Calling'))).toHaveLength(1);
    // The report, in the language the user reads.
    const written = await until(() => (task(id).summarySource === 'claude' ? task(id) : null));
    expect(written).toMatchObject({ outcome: 'achieved', todoWhen: 'Tuesday, 10:30', status: 'completed' });

    // What Claude knew: the rules, this call, and everything that was said.
    const [first, , third] = claude.live;
    expect(first.model).toBe('claude-sonnet-5-5');
    expect(first.system[1].text).toContain('Book a check-up for next week');
    expect(first.system[1].text).toContain('Ayşe Kaya');
    expect(first.messages[0].content).toContain('<heard>Praxis Doktor Müller, guten Tag.</heard>');
    expect(third.messages.map((message: { role: string }) => message.role)).toEqual([
      'user', 'assistant', 'user', 'assistant', 'user',
    ]);
  });

  it('does not mind which comes first, the connection or the report', async () => {
    const phone = company();
    const { order, task, report, pickUp, over } = await ready(phone, ['Guten Tag.', '[end] Danke, auf Wiederhören!']);
    const { id } = await order();
    const line = await pickUp();
    await until(() => task(id).status === 'in_progress');
    line.says('Hallo?');
    await until(() => line.spoken.length === 1);
    expect((await report('answered')).statusCode).toBe(204);
    line.voiceDone();
    line.says('Ja, bitte?');
    await until(() => line.spoken.length === 2);
    line.voiceDone();
    expect((await over(id)).status).toBe('completed');
  });

  it('keeps what was said when the other side hangs up', async () => {
    const phone = company();
    const { order, report, pickUp, over } = await ready(phone, ['Ich rufe wegen eines Termins an.']);
    const { id } = await order();
    const line = await pickUp();
    line.says('Ja, hallo?');
    await until(() => line.spoken.length === 1);
    line.says('Dafür habe ich jetzt', false);
    await pause(20);
    line.close();
    await report('completed');
    const finished = await over(id);
    expect(finished.status).toBe('completed');
    expect(finished.lines.at(-1)).toMatchObject({ role: 'other', text: 'Dafür habe ich jetzt' });
    expect(finished.errorCode).toBeNull();
  });

  it.each([
    ['busy', 'busy', 'no_answer'],
    ['no_answer', 'no_answer', 'no_answer'],
    ['declined', 'declined', 'no_answer'],
    ['invalid_number', 'invalid_number', null],
    ['technical', 'technical', null],
  ] as const)('says why nobody was reached: %s', async (what, errorCode, outcome) => {
    const phone = company();
    const { order, report, task } = await ready(phone);
    const { id } = await order();
    await report(what);
    expect(task(id)).toMatchObject({ status: 'failed', errorCode, outcome, lines: [] });
    // A second report about the same call changes nothing.
    await report('completed');
    expect(task(id)).toMatchObject({ status: 'failed', errorCode });
  });

  it('is hung up without a word when a mailbox answers', async () => {
    const phone = company();
    const { order, pickUp, over } = await ready(phone, ['[mailbox]']);
    const { id } = await order();
    const line = await pickUp();
    line.says('Der gewünschte Gesprächspartner ist nicht erreichbar. Bitte hinterlassen Sie eine Nachricht.', true);
    expect(await over(id)).toMatchObject({ status: 'failed', errorCode: 'voicemail', outcome: 'no_answer' });
    expect(line.spoken).toEqual([]);
    await until(() => phone.hangUps().length === 1);
  });

  it('ends when the user hangs up, while it rings and while people talk', async () => {
    const phone = company();
    const { api, order, pickUp, task } = await ready(phone, ['Ich rufe wegen eines Termins an.']);
    const ringing = await order();
    expect((await api('POST', `/api/tasks/${ringing.id}/cancel`)).json()).toMatchObject({
      status: 'failed',
      errorCode: 'cancelled',
    });
    await until(() => phone.hangUps().length === 1);
    // Somebody picks up all the same: nobody is there any more.
    const late = new Line(app!, phone.dialled(0).relayUrl);
    await expect(late.open()).rejects.toThrow('turned away');

    const { id } = await order();
    const line = await pickUp(1);
    line.says('Praxis Müller.');
    await until(() => line.spoken.length === 1);
    const cancelled = (await api('POST', `/api/tasks/${id}/cancel`)).json();
    expect(cancelled.lines[0]).toMatchObject({ role: 'other', text: 'Praxis Müller.' });
    await until(() => phone.hangUps().length === 2);
    expect(phone.hangUps()[1]).toBe(phone.callId(1));
    await until(() => line.ended === 'closed');
    expect(task(id).status).toBe('completed');
  });

  it('is ended if the user hangs up before there is a call', async () => {
    const phone = company();
    let placed: () => void = () => {};
    phone.instead = async (asked) => {
      if (phone.dials().includes(asked)) await new Promise<void>((resolve) => (placed = resolve));
    };
    const { api, app: built, task } = await ready(phone);
    const ordered = api('POST', '/api/tasks', callBody);
    await until(() => phone.dials().length === 1);
    const { id } = phone.dialled().taskId ? built.store.get(phone.dialled().taskId)! : { id: '' };
    await api('POST', `/api/tasks/${id}/cancel`);
    placed();
    await ordered;
    await until(() => phone.hangUps().length === 1);
    expect(task(id)).toMatchObject({ status: 'failed', errorCode: 'cancelled' });
  });

  it.each([
    ['invalid_number', 'invalid_number', false],
    ['account', 'provider_account', true],
    ['blocked', 'blocked', true],
  ] as const)('is refused with the reason: %s', async (kind, errorCode, advice) => {
    const phone = company();
    phone.instead = (asked) => (phone.dials().includes(asked) ? phone.refusal(kind) : null);
    const { api, said } = await ready(phone);
    const answer = await api('POST', '/api/tasks', callBody);
    expect(answer.statusCode).toBe(502);
    expect(answer.json()).toMatchObject({ status: 'failed', errorCode });
    expect(said.some((line) => line.startsWith('! '))).toBe(advice);
    expect(phone.hangUps()).toEqual([]);
  });

  it('follows a call whose request failed on the way back', async () => {
    const phone = company();
    phone.instead = (asked) =>
      phone.dials().includes(asked) ? { status: 500, body: { message: 'gateway' } } : null;
    const { app: built, api, pickUp, over } = await ready(phone, ['[end] Auf Wiederhören!']);
    phone.instead = async (asked) => {
      if (!phone.dials().includes(asked)) return null;
      // It rings already while the request is still under way.
      const { url, headers, payload } = phone.report('answered');
      await built.fastify.inject({ method: 'POST', url, headers, payload });
      return { status: 500, body: { message: 'gateway' } };
    };
    const answer = await api('POST', '/api/tasks', callBody);
    expect(answer.statusCode).toBe(201);
    const { id } = answer.json();
    const line = await pickUp();
    line.says('Hallo?');
    await until(() => line.spoken.length === 1);
    line.voiceDone();
    expect((await over(id)).status).toBe('completed');
  });

  it('ends, and says so, when Claude cannot be reached', async () => {
    const failing = () =>
      new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'no' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    const phone = company();
    const { order, pickUp, over } = await ready(phone, [failing(), failing()]);
    const { id } = await order();
    const line = await pickUp();
    line.says('Praxis Müller.');
    await until(() => line.spoken.join(' ').includes('technisches Problem'));
    line.voiceDone();
    expect(await over(id)).toMatchObject({ status: 'completed', errorCode: 'technical' });
    await until(() => phone.hangUps().length === 1);
  });

  it('takes reports only from the company, and only fresh ones', async () => {
    const phone = company();
    const { app: built, order, report, task, said } = await ready(phone);
    const { id } = await order();
    expect((await report('completed', { forged: true })).statusCode).toBe(401);
    const elsewhere = phone.dialled().eventsUrl.replace(built.webhookSecret, 'f'.repeat(48));
    expect((await report('completed', { url: elsewhere })).statusCode).toBe(401);
    if (phone.name === 'telnyx') {
      expect((await report('completed', { at: Date.now() - 6 * 60_000 })).statusCode).toBe(401);
      expect((await report('completed', { at: Date.now() + 6 * 60_000 })).statusCode).toBe(401);
    }
    expect(task(id).status).toBe('dialing');
    expect(said.filter((line) => line.includes('was refused'))).toHaveLength(1);
    expect((await report('busy')).statusCode).toBe(204);
    expect(task(id).errorCode).toBe('busy');
  });

  it('is a conversation with whoever was told its address, once', async () => {
    const phone = company();
    const { app: built, order, pickUp, task } = await ready(phone, ['Guten Tag.']);
    const invented = new Line(built, `${PUBLIC_URL.replace('https', 'wss')}${RELAY_PATH}${'a'.repeat(43)}`);
    await expect(invented.open()).rejects.toThrow('turned away');
    expect(invented.ended).toBe(404);

    const { id } = await order();
    // Somebody who has the address but speaks of another call.
    const wrong = new Line(built, phone.dialled().relayUrl);
    await wrong.open();
    wrong.send(phone.setup('another call'));
    await until(() => wrong.ended === 'closed');
    expect(task(id).status).toBe('dialing');

    const line = await pickUp();
    await until(() => task(id).status === 'in_progress');
    const second = new Line(built, phone.dialled().relayUrl);
    await expect(second.open()).rejects.toThrow('turned away');
    line.says('Hallo?');
    await until(() => line.spoken.length === 1);
  });

  it('has no other door than the company’s own', async () => {
    const phone = company();
    const { app: built, order, task } = await ready(phone);
    const { id } = await order();
    const ended = { event: 'call_ended', call: { call_id: phone.callId(), metadata: { task_id: id }, duration_ms: 600_000 } };
    const knock = (url: string) => built.fastify.inject({ method: 'POST', url, payload: ended });
    expect((await knock(`/webhooks/retell/${built.webhookSecret}`)).statusCode).toBe(404);
    expect((await knock('/webhooks/retell')).statusCode).toBe(404);
    // Too large for a report: it is not even read.
    const large = await built.fastify.inject({
      method: 'POST',
      ...phone.report('completed'),
      payload: 'x'.repeat(70_000),
    });
    expect(large.statusCode).toBe(413);
    expect(task(id).status).toBe('dialing');
  });

  it('does not keep the line of somebody it has turned away', async () => {
    const { app: built } = await ready(company());
    const { port } = built.fastify.server.address() as { port: number };
    const stranger = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    const closed = new Promise((resolve) => stranger.once('close', resolve));
    let answer = '';
    stranger.on('data', (data) => (answer += data.toString()));
    // They never say that they are done.
    stranger.write(
      'GET /relay/nobody HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n' +
        'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n',
    );
    stranger.on('error', () => {});
    const ticking = setInterval(() => stranger.write('x'), 20);
    await closed;
    clearInterval(ticking);
    expect(answer).toContain('404');
  });

  it('is hung up when the server is stopped', async () => {
    const phone = company();
    const { app: built, order, pickUp } = await ready(phone, ['Guten Tag.']);
    const { id } = await order();
    const line = await pickUp();
    line.says('Hallo?');
    await until(() => line.spoken.length === 1);
    const states: string[] = [];
    vi.spyOn(built.store, 'close').mockImplementation(() => {
      const task = built.store.get(id)!;
      states.push(task.status, task.errorCode ?? '');
    });
    await built.fastify.close();
    app = null;
    expect(phone.hangUps()).toEqual([phone.callId()]);
    expect(states).toEqual(['completed', 'technical']);
    await until(() => line.ended === 'closed');
  });

  it('does not ring on when the server is stopped, whoever is still connected to it', async () => {
    const phone = company();
    const { app: built, order } = await ready(phone, [], { options: { lastAnswersMs: 60 } });
    await order();
    // Somebody has begun a request, and never finishes it.
    const { port } = built.fastify.server.address() as AddressInfo;
    const stranger = connect({ port, host: '127.0.0.1' });
    stranger.on('error', () => {});
    stranger.write('POST /api/devices HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{');
    await pause(30);
    await built.fastify.close();
    app = null;
    expect(phone.hangUps()).toEqual([phone.callId()]);
  });

  it('nor when it is stopped while the call is being placed', async () => {
    const phone = company();
    phone.instead = async (asked) => {
      if (phone.dials().includes(asked)) await pause(150);
      return null;
    };
    const { app: built, order, api } = await ready(phone);
    const ordering = order();
    await until(() => phone.dials().length === 1);
    const stopped = built.fastify.close();
    app = null;
    expect(await ordering).toMatchObject({ status: 'failed', errorCode: 'technical' });
    await stopped;
    expect(phone.hangUps()).toEqual([phone.callId()]);
    expect(phone.dials()).toHaveLength(1);
  });

  it('is followed even if the answer to the request for it gets lost', async () => {
    const phone = company();
    let lose = () => {};
    phone.instead = async (asked) => {
      if (!phone.dials().includes(asked)) return null;
      await new Promise<void>((resolve) => (lose = resolve));
      throw new TypeError('fetch failed: the connection was reset');
    };
    const { order, report, pickUp, over } = await ready(phone, ['Ich rufe wegen eines Termins an.']);
    const ordering = order();
    await until(() => phone.dials().length === 1);
    // The phone company is dialling, and says so. Its answer never arrives.
    expect((await report('placed')).statusCode).toBe(204);
    lose();
    const { id, status } = await ordering;
    expect(status).toBe('dialing');

    const line = await pickUp();
    line.says('Praxis Müller, guten Tag.');
    await until(() => line.spoken.length === 1);
    line.close();
    await report('completed');
    expect(await over(id)).toMatchObject({ status: 'completed' });
    expect(phone.dials()).toHaveLength(1);
  });

  it('is ended at once if it turns up after its request has failed', async () => {
    const phone = company();
    phone.instead = (asked) => {
      if (phone.dials().includes(asked)) throw new TypeError('fetch failed: the connection was reset');
      return null;
    };
    const { api, report } = await ready(phone);
    expect((await api('POST', '/api/tasks', callBody)).statusCode).toBe(502);
    expect((await report('placed')).statusCode).toBe(204);
    await until(() => phone.hangUps().length === 1);
    expect(phone.hangUps()).toEqual([phone.callId()]);
  });

  it('is ended as soon as it has a name if the user has hung up by then', async () => {
    const phone = company();
    let answer = () => {};
    phone.instead = async (asked) => {
      if (phone.dials().includes(asked)) await new Promise<void>((resolve) => (answer = resolve));
      return null;
    };
    const { app: built, order, report, api } = await ready(phone);
    const ordering = order();
    await until(() => phone.dials().length === 1);
    const [{ id }] = (await api('GET', '/api/tasks')).json();
    expect((await api('POST', `/api/tasks/${id}/cancel`)).statusCode).toBe(200);
    await report('placed');
    await until(() => phone.hangUps().length === 1);
    answer();
    expect(await ordering).toMatchObject({ errorCode: 'cancelled' });
    expect(built.store.get(id)).toMatchObject({ errorCode: 'cancelled' });
  });

  it('never rings a number again that said so on the phone', async () => {
    const phone = company();
    const built = await ready(phone, ['Ich rufe wegen eines Termins an.', '[never] Bitte entschuldigen Sie. Auf Wiederhören!']);
    const { id } = await built.order();
    const line = await built.pickUp();
    line.says('Ja?');
    await until(() => line.spoken.length === 1);
    line.voiceDone();
    line.says('Rufen Sie hier nie wieder an!');
    await until(() => line.spoken.length === 2);
    line.voiceDone();
    await built.over(id);
    const again = await built.api('POST', '/api/tasks', callBody);
    expect([again.statusCode, again.json().code]).toEqual([400, 'number_not_allowed']);
    expect(phone.dials()).toHaveLength(1);
    expect(built.said.join('\n')).toContain('MAY_CALL_AGAIN');
  });

  it.each([
    ['they hang up on it', 'they'],
    ['the user hangs up on it', 'the user'],
    ['it is said into the goodbye', 'nobody'],
  ] as const)('nor one that said so at the very end: %s', async (_how, whoHangsUp) => {
    const phone = company();
    const built = await ready(phone, [
      whoHangsUp === 'nobody' ? '[end] Dann entschuldigen Sie die Störung. Auf Wiederhören!' : 'Ich rufe wegen eines Termins an.',
      '[never]',
    ]);
    const { id } = await built.order();
    const line = await built.pickUp();
    line.says('Ja?');
    await until(() => line.spoken.length === 1);
    line.says('Rufen Sie nie wieder an!', whoHangsUp === 'nobody');
    await pause(10);
    if (whoHangsUp === 'they') line.close();
    if (whoHangsUp === 'the user') await built.api('POST', `/api/tasks/${id}/cancel`);
    line.voiceDone();
    await built.over(id);
    await until(() => built.app.store.refusesCalls(NUMBER));
    expect((await built.api('POST', '/api/tasks', callBody)).json().code).toBe('number_not_allowed');
  });

  it('is not placed while it is open what they said last', async () => {
    const phone = company();
    // Claude is overloaded when it is asked, and has recovered a moment later.
    const built = await ready(
      phone,
      ['Ich rufe wegen eines Termins an.', refused(529), refused(529), '[never]'],
      { options: { relayAskAgainMs: [150] } },
    );
    const { id } = await built.order();
    const line = await built.pickUp();
    line.says('Ja?');
    await until(() => line.spoken.length === 1);
    line.voiceDone();
    line.says('Rufen Sie hier nie wieder an!', false);
    await pause(10);
    line.close();
    await built.report('completed');
    await built.over(id);
    const again = await built.api('POST', '/api/tasks', callBody);
    expect([again.statusCode, again.json().code]).toEqual([503, 'check_failed']);
    await until(() => built.app.store.refusesCalls(NUMBER));
    expect((await built.api('POST', '/api/tasks', callBody)).json().code).toBe('number_not_allowed');
    expect(phone.dials()).toHaveLength(1);
  });

  it.each([
    ['is stopped', true],
    ['crashes', false],
  ])('nor is it forgotten what they said last when the server %s just then', async (_what, orderly) => {
    const phone = company();
    const before = await ready(phone, ['Ich rufe wegen eines Termins an.'], { env: onDisk() });
    const { id } = await before.order();
    const line = await before.pickUp();
    line.says('Ja?');
    await until(() => line.spoken.length === 1);
    line.voiceDone();
    line.says('Rufen Sie hier nie wieder an!', orderly ? false : undefined);
    await until(() => before.task(id).lines.at(-1)?.text.startsWith('Rufen Sie hier nie'));
    if (orderly) await before.app.fastify.close();

    const after = await ready(phone, ['[never]'], { env: onDisk() });
    expect(after.task(id)).toMatchObject({ status: 'completed', errorCode: 'technical' });
    await until(() => after.app.store.refusesCalls(NUMBER));
    expect(after.claude.live[0].messages.at(-1).content).toContain('Rufen Sie hier nie wieder an!');
    if (!orderly) await before.app.fastify.close();
  });

  it('is ended if nobody here is holding it', async () => {
    const phone = company();
    phone.instead = (asked) => {
      if (phone.dials().includes(asked)) throw new TypeError('fetch failed: the connection was reset');
    };
    const { order, report, task, api } = await ready(phone);
    const { id } = await api('POST', '/api/tasks', callBody).then((answer) => answer.json());
    expect(id ?? (await order()).id).toBeTruthy();
    await until(() => task(id).status === 'failed');
    // The request had arrived all the same: the phone rings, and somebody picks up.
    expect((await report('answered')).statusCode).toBe(204);
    await until(() => phone.hangUps().length === 1);
    await expect(new Line(app!, phone.dialled().relayUrl).open()).rejects.toThrow('turned away');
    expect((await report('completed')).statusCode).toBe(204);
    expect(phone.hangUps()).toEqual([phone.callId()]);
  });

  it('is a technical problem if they pick up and no conversation begins', async () => {
    const phone = company();
    const { order, report, task, said } = await ready(phone);
    const { id } = await order();
    await report('answered');
    await report('completed');
    expect(task(id)).toMatchObject({ status: 'failed', errorCode: 'technical', outcome: null });
    expect(said.find((line) => line.startsWith('! '))).toContain('VOICE_DE');
  });

  it('is a technical problem if the connection breaks while they talk', async () => {
    const phone = company();
    const why = 'Ich rufe wegen eines Termins an.';
    const { order, report, pickUp, over } = await ready(phone, [why, why]);
    const broken = async (index: number, trouble: boolean) => {
      const { id } = await order();
      const line = await pickUp(index);
      line.says('Praxis Müller, einen Moment bitte.');
      await until(() => line.spoken.length === 1);
      if (trouble) line.send({ type: 'error', description: 'The speech recognition failed' });
      await pause(10);
      line.close();
      await until(() => phone.hangUps().includes(phone.callId(index)));
      await report('completed', { index, fromHere: true });
      return over(id);
    };
    expect(await broken(0, true)).toMatchObject({ status: 'completed', errorCode: 'technical' });
    // Without an error, only Telnyx says who has ended a call.
    expect(await broken(1, false)).toMatchObject({
      status: 'completed',
      errorCode: phone.name === 'telnyx' ? 'technical' : null,
    });
  });

  it('is not placed before the phone side is set up', async () => {
    const phone = company();
    phone.numbers = [];
    const { app: built, api } = await server(phone);
    expect((await api('POST', '/api/tasks', callBody)).json().code).toBe('not_ready');
    expect(await built.setUpPhone()).toMatchObject({ ready: false, problem: 'no_number' });
    expect((await api('POST', '/api/tasks', callBody)).statusCode).toBe(503);
    phone.numbers = [FROM_NUMBER, '+4930555001'];
    expect(await built.setUpPhone()).toMatchObject({ ready: false, problem: 'several_numbers' });
    phone.numbers = [FROM_NUMBER];
    expect(await built.setUpPhone()).toMatchObject({ ready: true, fromNumber: FROM_NUMBER });
    // Another number, bought later, changes nothing.
    phone.numbers = ['+4930555001', FROM_NUMBER];
    expect(await built.setUpPhone()).toMatchObject({ ready: true, fromNumber: FROM_NUMBER });
    expect(phone.dials()).toHaveLength(0);
  });

  it('is announced for what it is: written down, not recorded', async () => {
    const phone = company();
    const { api, app: built } = await server(phone);
    expect((await built.fastify.inject({ url: '/health' })).json()).toMatchObject({
      provider: phone.name,
      simulated: false,
      callRecord: 'written',
    });
    expect((await api('GET', '/api/session')).json()).toMatchObject({
      callRecord: 'written',
      canAnswerCalls: false,
      ready: false,
      reachable: true,
    });
  });
});

describe('Claude on the phone', () => {
  it('is asked plainly if the quick settings are not understood, and remembers that', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const phone = telnyx();
    const refused = new Response(
      JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'thinking: unknown type' } }),
      { status: 400, headers: { 'content-type': 'application/json' } },
    );
    const { claude, order, pickUp, over } = await ready(
      phone,
      [refused, 'Guten Tag.', '[end] Auf Wiederhören!'],
      { env: { ANTHROPIC_LIVE_MODEL: 'claude-of-tomorrow' } },
    );
    const { id } = await order();
    const line = await pickUp();
    line.says('Hallo?');
    await until(() => line.spoken.length === 1);
    line.voiceDone();
    line.says('Tschüss.');
    await until(() => line.spoken.length === 2);
    line.voiceDone();
    await over(id);
    expect(claude.live.map((request) => [request.model, 'output_config' in request])).toEqual([
      ['claude-of-tomorrow', true],
      ['claude-of-tomorrow', false],
      ['claude-of-tomorrow', false],
    ]);
  });

  it('is where a missing model is noticed, too, and the owner hears of it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const gone = () =>
      new Response(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'model: claude-gone' } }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    const { order, pickUp, said } = await ready(telnyx(), [gone(), gone(), gone()], {
      env: { ANTHROPIC_LIVE_MODEL: 'claude-gone' },
    });
    await order();
    const line = await pickUp();
    line.says('Hallo?');
    await until(() => said.some((entry) => entry.startsWith('! Claude does not know the model')));
  });

  it('ends the call politely when Claude does not want to go on', async () => {
    const phone = telnyx();
    const { order, pickUp, over } = await ready(phone, [streamed('', 'refusal')]);
    const { id } = await order();
    const line = await pickUp();
    line.says('Hallo?');
    await until(() => line.spoken.join(' ').includes('Auf Wiederhören'));
    line.voiceDone();
    expect((await over(id)).errorCode).toBe('technical');
  });

  it('knows where people can complain, and has them told so before the goodbye, on a server for everybody', async () => {
    const phone = telnyx();
    const { app: built, claude } = await server(phone, ['Guten Tag.', '[end] Danke. Auf Wiederhören!'], {
      env: {
        HOSTED: 'true',
        REQUIRE_KEY: undefined,
        CALLING_HOURS: 'none',
        PUBLISHER_NAME: 'Erika Muster',
        PUBLISHER_ADDRESS: 'Musterweg 1, 12345 Berlin',
        PUBLISHER_EMAIL: 'post@yaver.example.com',
      },
    });
    await built.setUpPhone();
    const { key } = (await built.fastify.inject({ method: 'POST', url: '/api/devices' })).json();
    const ordered = await built.fastify.inject({
      method: 'POST',
      url: '/api/tasks',
      headers: { authorization: `Bearer ${key}` },
      payload: callBody,
    });
    expect(ordered.statusCode).toBe(201);
    const line = new Line(built, phone.dialled().relayUrl);
    await line.open();
    line.send(phone.setup());
    line.says('Hallo?');
    await until(() => line.spoken.length === 1);
    expect(claude.live[0].system[1].text).toContain('everything about it is at yaver Punkt example Punkt com.');
    expect(line.spoken[0]).not.toContain('widersprechen');
    line.says('Nein, danke.');
    await until(() => line.spoken.length === 2);
    expect(line.spoken[1]).toBe(
      'Danke. Noch ein Hinweis: Sie haben das Recht, der Verwendung Ihrer Daten zu widersprechen. Mehr dazu steht auf yaver Punkt example Punkt com. Auf Wiederhören!',
    );
  });
});
