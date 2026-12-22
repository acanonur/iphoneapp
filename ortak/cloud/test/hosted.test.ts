/** What only the hosted service has to get right. The rest is in the tests it shares with the Node server. */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SCHEMA_VERSION } from '../../server/src/schema.js';
import type { Env } from '../src/env.js';
import { host, service, somewhere } from './service.js';

const server = service({ CONTACT_NAME: 'Ada <Lovelace>', CONTACT_EMAIL: 'help@example.com' });
const { request } = host(server);
let origin = '';

beforeAll(async () => {
  ({ origin } = (await server.listen()).url);
});
afterAll(() => server.close());

const worker = () => server.getWorker<Env>();
const projects = () => worker().listDurableObjectIds('PROJECTS');
const storage = (id: string) => worker().getDurableObjectStorage('PROJECTS', { id });
const invite = async (code: string) => (await worker().getEnv()).INVITES.getByName(code);
/** What happens by itself once nobody has needed a project for a few seconds. */
const sleep = (id: string) => worker().evictDurableObject('PROJECTS', { id, webSockets: 'hibernate' });

async function start(userName = 'Ada') {
  const { status, body } = await request('POST', '/api/spaces', { body: { spaceName: 'Home', userName } });
  expect(status).toBe(201);
  return { id: body.space.id as string, code: body.space.inviteCode as string, token: body.token as string, userId: body.user.id as string };
}

async function join(inviteCode: string, userName = 'Deniz') {
  const { status, body } = await request('POST', '/api/spaces/join', { body: { inviteCode, userName } });
  expect(status).toBe(201);
  return { token: body.token as string, userId: body.user.id as string };
}

const write = (token: string, title: string) =>
  request('POST', '/api/sync', {
    token,
    body: { changes: { notes: [{ id: title, updatedAt: Date.now(), deleted: false, title, body: '' }] } },
  });

/** A phone with the app on screen. */
async function phone(token: string) {
  const socket = new WebSocket(`${origin.replace('http', 'ws')}/api/ws?token=${token}`);
  const heard: any[] = [];
  socket.onmessage = ({ data }) => void heard.push(JSON.parse(String(data)));
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('not let in'));
  });
  return {
    say: (message: object) => socket.send(JSON.stringify(message)),
    hears: (message: object) => vi.waitFor(() => expect(heard).toContainEqual(expect.objectContaining(message))),
    /** Who is doing something, as far as this phone knows. */
    around: () => heard.filter((message) => message.type === 'presence').at(-1)?.entries.map((entry: any) => entry.name),
    forget: () => void heard.splice(0),
    /** Hangs up, and says whether that went as it should. */
    close: () =>
      new Promise<boolean>((resolve) => {
        socket.onclose = ({ wasClean }) => resolve(wasClean);
        socket.close();
      }),
  };
}

describe('a project that has gone to sleep', () => {
  it('wakes up to pass on news', async () => {
    const ada = await start();
    const deniz = await join(ada.code);
    const listening = await phone(deniz.token);
    await listening.hears({ type: 'hello' });

    await sleep(ada.id);
    listening.forget();
    const { body } = await write(ada.token, 'Boiler');
    await listening.hears({ type: 'rev', rev: body.rev });
    listening.close();
  });

  it('remembers who is shopping, until they stop', async () => {
    const ada = await start();
    const deniz = await join(ada.code);
    const [shopping, listening] = [await phone(ada.token), await phone(deniz.token)];
    shopping.say({ type: 'presence', context: 'shopping' });
    await vi.waitFor(() => expect(listening.around()).toEqual(['Ada']));

    await sleep(ada.id);
    const { body } = await request('GET', '/api/me', { token: deniz.token });
    expect(body.presence).toMatchObject([{ userId: ada.userId, context: 'shopping' }]);

    await sleep(ada.id);
    shopping.close();
    await vi.waitFor(() => expect(listening.around()).toEqual([]));
    listening.close();
  });

  it('is left asleep by a phone that checks its connection', async () => {
    const ada = await start();
    const listening = await phone(ada.token);
    await listening.hears({ type: 'hello' });
    await sleep(ada.id);
    listening.say({ type: 'ping' });
    // The project itself would have added where it has got to.
    await listening.hears({ type: 'pong' });
    // Only something that is running can be put to sleep.
    await expect(sleep(ada.id)).rejects.toThrow('not currently running');
    listening.close();
  });

  it('is brought up to date when an older version made it', async () => {
    const ada = await start();
    await write(ada.token, 'Boiler');
    await write(ada.token, 'Secret');
    const sql = await storage(ada.id);
    await sql.exec('ALTER TABLE notes DROP COLUMN linked_event_id');
    await sql.exec('ALTER TABLE users DROP COLUMN attempt_hash');
    // Deleted records used to keep what they said.
    await sql.exec("UPDATE notes SET deleted = 1 WHERE id = 'Secret'");
    await sql.exec("UPDATE meta SET value = '1' WHERE key = 'schema_version'");
    await sleep(ada.id);

    expect((await write(ada.token, 'Radiators')).status).toBe(200);
    const { body } = await request('GET', '/api/sync', { token: ada.token });
    expect(body.changes.notes.map((note: any) => note.title)).toEqual(['Boiler', '', 'Radiators']);
    expect(await sql.exec("SELECT value FROM meta WHERE key = 'schema_version'")).toEqual([{ value: String(SCHEMA_VERSION) }]);
  });
});

describe('what one project may use', () => {
  it('ends for the day before it is felt by the others, and nobody loses anything', async () => {
    const ada = await start();
    const deniz = await join(ada.code);
    const send = (who: { token: string }, ids: string[]) =>
      request('POST', '/api/sync', {
        token: who.token,
        body: { changes: { tasks: ids.map((id) => ({ id, updatedAt: Date.now(), deleted: false, title: id })) } },
      });
    const many = (batch: number, size = 500) => Array.from({ length: size }, (_, i) => `t${batch}-${i}`);
    expect((await send(ada, many(0, 501))).status).toBe(400);

    let accepted = 0;
    let status = 200;
    for (let batch = 1; status === 200 && batch < 40; batch++) {
      ({ status } = await send(ada, many(batch)));
      if (status === 200) accepted += 500;
      // Going to sleep in between does not start it over.
      if (batch === 2) await sleep(ada.id);
    }
    expect(status).toBe(429);
    expect(accepted).toBeGreaterThanOrEqual(8000);
    expect(accepted).toBeLessThanOrEqual(12_000);

    // The other person cannot send either, but everything can be read.
    expect((await send(deniz, ['theirs'])).body.message).toContain('The rest follows after midnight');
    const { status: reading, body } = await request('GET', '/api/sync', { token: deniz.token });
    expect([reading, body.changes.tasks.length]).toEqual([200, 1000]);
    expect((await write((await start()).token, 'Somebody else')).status).toBe(200);

    // The next day it is all as it was.
    await (await storage(ada.id)).exec("UPDATE meta SET value = '2026-01-01 ' || substr(value, 12) WHERE key = 'written'");
    expect((await send(deniz, ['theirs'])).status).toBe(200);
  });
});

describe('what one project may hold', () => {
  it('is a lot, and once that is used up, things can still be deleted', async () => {
    const ada = await start();
    await write(ada.token, 'Boiler');
    const database = await storage(ada.id);
    for (let i = 0; i < 53; i++) {
      await database.exec(`INSERT INTO meta (key, value) VALUES ('filler ${i}', zeroblob(2000000))`);
    }

    const { status, body } = await write(ada.token, 'Meters');
    expect(status).toBe(200);
    expect(body.errors).toEqual([expect.objectContaining({ id: 'Meters', message: 'there is no more room in this project' })]);
    const gone = { notes: [{ id: 'Boiler', updatedAt: Date.now() + 1, deleted: true }] };
    const removed = await request('POST', '/api/sync', { token: ada.token, body: { changes: gone } });
    expect(removed.body).toMatchObject({ applied: { notes: ['Boiler'] }, errors: [] });

    await database.exec("DELETE FROM meta WHERE key LIKE 'filler %'");
    expect((await write(ada.token, 'Meters')).body).toMatchObject({ applied: { notes: ['Meters'] } });
  });
});

describe('hanging up', () => {
  it('is answered, awake or not', async () => {
    const ada = await start();
    const [one, other] = [await phone(ada.token), await phone(ada.token)];
    expect(await one.close()).toBe(true);
    await sleep(ada.id);
    expect(await other.close()).toBe(true);
  });
});

describe('leaving nothing behind', () => {
  const tables = async (id: string) => (await storage(id)).exec("SELECT name FROM sqlite_master WHERE name NOT LIKE '\\_cf%' ESCAPE '\\'");

  it('empties a project once its last person has gone', async () => {
    const ada = await start();
    await write(ada.token, 'Boiler');
    expect(await tables(ada.id)).not.toEqual([]);
    expect(await (await invite(ada.code)).project()).toBe(ada.id);

    const { body } = await request('DELETE', '/api/me', { token: ada.token });
    expect(body).toMatchObject({ projectDeleted: true });
    expect(await tables(ada.id)).toEqual([]);
    expect(await (await invite(ada.code)).project()).toBeNull();

    for (const asleep of [false, true]) {
      if (asleep) await sleep(ada.id);
      expect((await request('GET', '/api/sync', { token: ada.token })).status).toBe(401);
      expect((await write(ada.token, 'Too late')).status).toBe(401);
      await expect(phone(ada.token)).rejects.toThrow('not let in');
      expect((await request('POST', '/api/spaces/join', { body: { inviteCode: ada.code, userName: 'X' } })).status).toBe(404);
    }
    expect(await tables(ada.id)).toEqual([]);
  });

  it('has one project, not two, for a phone that never got the first answer', async () => {
    const before = await projects();
    const body = { spaceName: 'Home', userName: 'Ada', attempt: `try-${before.length}` };
    const lost = await request('POST', '/api/spaces', { body });
    await sleep(lost.body.space.id);
    const { body: ada } = await request('POST', '/api/spaces', { body });
    expect(ada.space.id).toBe(lost.body.space.id);
    expect(await projects()).toHaveLength(before.length + 1);

    expect((await write(ada.token, 'Boiler')).status).toBe(200);
    // Now that Ada is in it, the same request leads nowhere.
    const again = await request('POST', '/api/spaces', { body });
    expect([again.status, again.body.error]).toEqual([409, 'conflict']);
    expect((await write(ada.token, 'Radiators')).status).toBe(200);

    await request('DELETE', '/api/me', { token: ada.token });
    expect(await tables(ada.space.id)).toEqual([]);
  });

  it('does not begin a project that is then refused', async () => {
    const before = await projects();
    expect((await request('POST', '/api/spaces', { body: { spaceName: 'Home' } })).status).toBe(400);
    for (const id of (await projects()).filter((id) => !before.includes(id))) expect(await tables(id)).toEqual([]);
  });

  it('does not begin one for a token that somebody made up', async () => {
    const ada = await start();
    const before = await projects();
    const [id = '', secret] = ada.token.split('.');
    const altered = (id.startsWith('0') ? '1' : '0') + id.slice(1);
    for (const token of [`${altered}.${secret}`, `${'0'.repeat(64)}.${secret}`, 'nonsense', '.', '']) {
      expect((await request('GET', '/api/sync', { token })).status).toBe(401);
      await expect(phone(token)).rejects.toThrow('not let in');
    }
    expect(await projects()).toEqual(before);
  });

  it('frees a code only for the project that has it', async () => {
    const code = await invite('TEST-CODE');
    expect(await code.claim('first')).toBe(true);
    expect(await code.claim('first')).toBe(true);
    expect(await code.claim('second')).toBe(false);
    await code.release('second');
    expect(await code.project()).toBe('first');
    await code.release('first');
    expect(await code.claim('second')).toBe(true);
  });

  it('frees the old code when there is a new one', async () => {
    const ada = await start();
    const { body } = await request('POST', '/api/spaces/rotate-invite', { token: ada.token });
    expect(await (await invite(ada.code)).project()).toBeNull();
    expect(await (await invite(body.inviteCode)).project()).toBe(ada.id);
  });
});

describe('the front door', () => {
  it('slows down whoever keeps trying, and nobody else', async () => {
    const here = somewhere();
    const hurried = host(server, () => here);
    const guess = () => hurried.request('POST', '/api/spaces/join', { body: { inviteCode: 'ZZZZ-ZZZZ', userName: 'X' } });
    const answers = await Promise.all(Array.from({ length: 30 }, guess));
    expect(answers.filter(({ status }) => status === 404)).toHaveLength(20);
    expect(answers.filter(({ status, body }) => status === 429 && body.error === 'too_many')).toHaveLength(10);

    expect((await hurried.request('POST', '/api/spaces', { body: { spaceName: 'Home', userName: 'X' } })).status).toBe(429);
    const ada = await start();
    // Someone who is in already is not a newcomer.
    expect((await hurried.request('GET', '/api/me', { token: ada.token })).status).toBe(200);
  });

  it('takes a request of a sensible size only', async () => {
    const ada = await start();
    const long = 'x'.repeat(10_000);
    const huge = { changes: { notes: [{ id: 'n', updatedAt: 1, deleted: false, title: 'Huge', body: 'x'.repeat(9_000_000) }] } };
    for (const { status, body } of [
      await request('POST', '/api/spaces', { body: { spaceName: 'Home', userName: 'Ada', long } }),
      await request('POST', '/api/spaces/join', { body: { inviteCode: ada.code, userName: 'Ada', long } }),
      await request('POST', '/api/sync', { token: ada.token, body: huge }),
    ]) {
      expect([status, body.error]).toEqual([400, 'invalid_request']);
    }
  });

  it('answers something that is not JSON without falling over', async () => {
    const response = await server.fetch('/api/spaces/join', { method: 'POST', headers: { 'cf-connecting-ip': somewhere() }, body: '{"invite' });
    expect([response.status, (await response.json() as any).error]).toEqual([400, 'invalid_request']);
  });

  it('asks to try again later when a project cannot answer', async () => {
    const ada = await start();
    await (await storage(ada.id)).exec('DROP TABLE notes');
    const { status, body } = await request('GET', '/api/sync', { token: ada.token });
    expect([status, body.error]).toEqual([503, 'unavailable']);
  });

  it('has pages for help and for privacy', async () => {
    const home = await server.fetch('/');
    expect(home.status).toBe(200);
    expect(await home.text()).toContain('mailto:help@example.com');

    const policy = await server.fetch('/privacy');
    expect(policy.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(policy.headers.get('content-security-policy')).toContain("default-src 'none'");
    const text = await policy.text();
    expect(text).toContain('Cloudflare');
    expect(text).toContain('Ada &lt;Lovelace&gt;');
    expect(text).not.toContain('Ada <Lovelace>');

    expect((await server.fetch('/privacy', { method: 'HEAD' })).status).toBe(200);
    expect((await server.fetch('/wp-login.php')).status).toBe(404);
  });
});
