import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { ServerArchive } from '../../shared/src/chatArchive.js';
import { ProjectClient } from '../../shared/src/client.js';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { schemaVersion } from '../src/migrate.js';
import { bearerToken } from '../src/projectApi.js';
import { SCHEMA_VERSION } from '../src/schema.js';
import { projectContract, type HostUnderTest } from './projectContract.js';

let app: App;

const host: HostUnderTest = {
  async request(method, path, { token, body } = {}) {
    const response = await app.fastify.inject({
      method: method as 'GET',
      url: path,
      headers: {
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
    const isJson = String(response.headers['content-type']).includes('json');
    return { status: response.statusCode, text: response.payload, body: isJson ? response.json() : null };
  },
};

function serve(env: Record<string, string> = {}): void {
  app = buildApp(loadConfig({ DB_PATH: ':memory:', LINK_PREVIEWS: 'false', ...env } as never));
}

beforeEach(() => serve());
afterEach(async () => {
  await app.close();
});

describe('the Node server', () => {
  projectContract(host);
});

describe('what only the Node server does', () => {
  async function start(name: string): Promise<{ token: string; code: string }> {
    const { body } = await host.request('POST', '/api/spaces', { body: { spaceName: name, userName: 'Ada' } });
    return { token: body.token, code: body.space.inviteCode };
  }

  const CHAT = [
    '16.08.2025, 14:03 - Ada: The boiler is leaking',
    '16.08.2025, 14:05 - Deniz: Calling the plumber',
  ].join('\n');

  const importChat = (token: string) =>
    host.request('POST', '/api/archive/import', { token, body: { content: CHAT, filename: 'WhatsApp Chat with Home.txt' } });
  const messages = async (token: string) => {
    const { body } = await host.request('GET', '/api/archive/chats', { token });
    return (body.chats as { messageCount: number }[]).reduce((sum, chat) => sum + chat.messageCount, 0);
  };

  it('lets two projects keep the same group chat', async () => {
    const home = await start('Home');
    const holiday = await start('Holiday');
    expect((await importChat(home.token)).body.addedCount).toBe(2);
    expect((await importChat(holiday.token)).body.addedCount).toBe(2);
    expect(await messages(home.token)).toBe(2);
    expect(await messages(holiday.token)).toBe(2);
  });

  it('still recognises a chat imported before ids included the project', async () => {
    const home = await start('Home');
    await importChat(home.token);
    // Put the ids back to how the first version wrote them.
    const { parseWhatsAppExport } = await import('../../shared/src/whatsapp.js');
    const fingerprints = parseWhatsAppExport(CHAT).messages.map((m) => m.fingerprint);
    const rows = app.ctx.db.prepare('SELECT id FROM archive_messages ORDER BY sent_at').all();
    rows.forEach((row, i) => {
      app.ctx.db.prepare('UPDATE archive_messages SET id = ? WHERE id = ?').run(`wa-${fingerprints[i]}`, String(row.id));
    });

    expect((await importChat(home.token)).body).toMatchObject({ addedCount: 0, duplicateCount: 2 });
    expect(await messages(home.token)).toBe(2);
  });

  it('pages back through a chat without losing or shuffling a busy minute', async () => {
    const { token } = await start('Home');
    const lines = Array.from({ length: 40 }, (_, i) => {
      const minute = String(Math.floor(i / 7)).padStart(2, '0');
      return `16.08.2025, 14:${minute} - Ada: message ${i}`;
    });
    await host.request('POST', '/api/archive/import', { token, body: { content: lines.join('\n'), chatName: 'Home' } });

    const seen: string[] = [];
    let before = '';
    for (let page = 0; page < 40; page++) {
      const { body } = await host.request('GET', `/api/archive/messages?chat=Home&limit=5${before}`, { token });
      seen.unshift(...body.messages.map((m: { body: string }) => m.body));
      before = `&before=${body.messages[0].sentAt}`;
      if (!body.hasMore) break;
    }
    expect(seen).toEqual(lines.map((_, i) => `message ${i}`));
  });

  it('lets a phone read on from a message it found, however much came after it', async () => {
    const { token } = await start('Home');
    const lines = Array.from({ length: 1200 }, (_, i) => {
      // Two to a minute.
      const [day, time] = new Date(Date.UTC(2025, 7, 16) + Math.floor(i / 2) * 60_000).toISOString().split('T');
      return `${day!.split('-').reverse().join('.')}, ${time!.slice(0, 5)} - Ada: message ${i}`;
    });
    await host.request('POST', '/api/archive/import', { token, body: { content: lines.join('\n'), chatName: 'Home' } });

    await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.fastify.server.address() as AddressInfo;
    const archive = new ServerArchive(new ProjectClient(`http://127.0.0.1:${port}`, token));
    const [found] = await archive.search('"message 100"', 1);

    const texts = (rows: { body: string }[]) => rows.map(({ body }) => body);
    const page = await archive.messages({ chat: 'Home', limit: 5, after: found!.sortAt });
    // Message 101 was sent in the same minute.
    expect(page.hasMore).toBe(true);
    expect(texts(page.messages)).toEqual([102, 103, 104, 105, 106, 107].map((i) => `message ${i}`));

    const last = await archive.messages({ chat: 'Home', limit: 5, after: Date.UTC(2025, 7, 16, 9, 58) });
    expect(last).toMatchObject({ hasMore: false });
    expect(texts(last.messages)).toEqual([1198, 1199].map((i) => `message ${i}`));
  });

  it('leaves nothing behind in the search index when a project ends', async () => {
    const home = await start('Home');
    const other = await start('Other');
    for (const { token } of [home, other]) await importChat(token);
    await host.request('DELETE', '/api/me', { token: home.token });

    const count = (table: string) => app.ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n;
    expect(count('search_index')).toBe(2);
    expect(count('search_docs')).toBe(2);
    expect(count('archive_messages')).toBe(2);
    expect(count('archive_imports')).toBe(1);
    expect(count('users')).toBe(1);
  });

  it('deletes the names of chats and shops too for somebody who takes everything along', async () => {
    const { token, code } = await start('Home');
    const deniz = (await host.request('POST', '/api/spaces/join', { body: { inviteCode: code, userName: 'Deniz' } })).body;
    for (const [person, store] of [[token, 'Rewe'], [deniz.token, 'Edeka']]) {
      const milk = { id: `milk-${store}`, updatedAt: 1, deleted: false, name: 'Milk', checked: true };
      await host.request('POST', '/api/sync', { token: person, body: { changes: { shoppingItems: [milk] } } });
      await host.request('POST', '/api/shopping/complete-run', { token: person, body: { store } });
      await host.request('POST', '/api/archive/import', { token: person, body: { content: CHAT, chatName: `Chat of ${store}` } });
    }
    await host.request('DELETE', '/api/me?content=remove', { token: deniz.token });

    const names = (table: string, column: string) =>
      app.ctx.db.prepare(`SELECT ${column} AS name FROM ${table}`).all().map(({ name }) => name);
    expect(names('shopping_runs', 'store')).toEqual(['Rewe']);
    expect(names('archive_imports', 'chat_name')).toEqual(['Chat of Rewe']);
  });

  it('leaves no word of what was deleted anywhere in its file', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ortak-'));
    onTestFinished(() => rmSync(folder, { recursive: true }));
    await app.close();
    serve({ DB_PATH: join(folder, 'ortak.db') });
    const { token } = await start('Home');
    const write = (updatedAt: number, note: object) =>
      host.request('POST', '/api/sync', { token, body: { changes: { notes: [{ id: 'n1', updatedAt, ...note }] } } });

    // Long enough to need pages of its own, which are then no longer needed.
    const body = `Surprise party ${'for everybody '.repeat(2_000)}`;
    await write(1, { deleted: false, title: 'Birthday', body: `Trampoline. ${body}` });
    await write(2, { deleted: false, title: 'Birthday', body });
    await write(3, { deleted: true });
    app.ctx.search.tidy();
    await app.close();

    const left = readFileSync(join(folder, 'ortak.db'), 'latin1').toLowerCase();
    expect(left).toContain('home');
    expect(['trampoline', 'birthday', 'surprise', 'everybody'].filter((word) => left.includes(word))).toEqual([]);
    serve();
  });

  it('finds a word with punctuation inside it', async () => {
    const { token } = await start('Home');
    await host.request('POST', '/api/sync', {
      token,
      body: { changes: { notes: [{ id: 'n1', updatedAt: 1, deleted: false, title: 'E-Mail an den Vermieter' }] } },
    });
    for (const q of ['e-mail', 'E-Ma', '"e mail"', 'vermieter e-mail']) {
      const { body } = await host.request('GET', `/api/search?q=${encodeURIComponent(q)}`, { token });
      expect([q, body.total]).toEqual([q, 1]);
    }
  });

  it('asks for the sign-up secret only when it has one', async () => {
    await app.close();
    serve({ SIGNUP_SECRET: 'built-in' });
    const attempt = (signupSecret?: string) =>
      host.request('POST', '/api/spaces', { body: { spaceName: 'Home', userName: 'Ada', signupSecret } });
    expect((await attempt()).status).toBe(403);
    expect((await attempt('wrong')).status).toBe(403);
    expect((await attempt('built-in')).status).toBe(201);
  });

  it('brings a database written by an older version up to date', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ortak-'));
    onTestFinished(() => rmSync(folder, { recursive: true }));
    const restart = async () => {
      await app.close();
      serve({ DB_PATH: join(folder, 'ortak.db') });
    };
    await restart();
    const { token } = await start('Home');
    const write = (id: string) =>
      host.request('POST', '/api/sync', {
        token,
        body: { changes: { notes: [{ id, updatedAt: 1, deleted: false, title: id, linkedEventId: 'e1' }] } },
      });
    await write('before');
    await write('deleted');
    app.ctx.db.exec(`
      ALTER TABLE notes DROP COLUMN linked_event_id;
      ALTER TABLE users DROP COLUMN attempt_hash;
      -- Deleted records used to keep what they said.
      UPDATE notes SET deleted = 1, body = 'The safe code is 1234' WHERE id = 'deleted';
      UPDATE meta SET value = '1' WHERE key = 'schema_version';
    `);

    await restart();
    expect((await write('after')).body.applied).toEqual({ notes: ['after'] });
    const { body } = await host.request('GET', '/api/sync', { token });
    expect(body.changes.notes.map((note: { id: string; linkedEventId: string | null }) => [note.id, note.linkedEventId])).toEqual([
      ['before', null],
      ['deleted', null],
      ['after', 'e1'],
    ]);
    expect(body.changes.notes[1]).toMatchObject({ deleted: true, title: '', body: '' });
    expect(app.ctx.db.prepare("SELECT title, body FROM notes WHERE id = 'deleted'").get()).toEqual({ title: '', body: '' });
    expect(schemaVersion(app.ctx.db)).toBe(SCHEMA_VERSION);
  });

  it('knows its own routes however their address is written', async () => {
    const { token } = await start('Home');
    const addresses = ['/%61pi/me', '/%61pi/sync', '/%61pi/search?q=x', '/%61pi/notes/n1.txt', '/%61pi/archive/chats', '/api%2Fme', '//api/me', '/API/me'];
    for (const address of addresses) {
      expect([address, (await host.request('GET', address)).status]).toEqual([address, expect.toBeOneOf([401, 404])]);
    }
    for (const address of ['/api/links/preview', '/%61pi/links/preview']) {
      expect((await host.request('POST', address, { body: { url: 'https://example.com' } })).status).toBe(401);
    }
    expect((await host.request('GET', '/api/me', { token })).status).toBe(200);
  });

  it('takes nothing more from somebody who is taken out while they are sending', async () => {
    const ada = await start('Home');
    const { body: deniz } = await host.request('POST', '/api/spaces/join', { body: { inviteCode: ada.code, userName: 'Deniz' } });
    await app.fastify.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.fastify.server.address() as AddressInfo;

    const body = JSON.stringify({ changes: { notes: [{ id: 'late', updatedAt: 1, deleted: false, title: 'Still here' }] } });
    const headers = { authorization: `Bearer ${deniz.token}`, 'content-type': 'application/json', 'content-length': body.length };
    const sending = request({ port, host: '127.0.0.1', path: '/api/sync', method: 'POST', headers });
    const answered = new Promise<number | undefined>((resolve) => sending.on('response', (response) => resolve(response.statusCode)));
    const arrived = new Promise((resolve) => app.fastify.server.once('request', resolve));
    sending.write(body.slice(0, 20));
    await arrived;

    await host.request('DELETE', `/api/members/${deniz.user.id}`, { token: ada.token });
    sending.end(body.slice(20));
    expect(await answered).toBe(401);
    expect((await host.request('GET', '/api/sync', { token: ada.token })).body.changes).toEqual({});
  });

  it('has pages for help and for privacy', async () => {
    expect((await host.request('GET', '/')).text).toContain('Ask the person who runs this server.');
    expect((await host.request('GET', '/privacy')).text).toContain('The person who runs this server.');

    await app.close();
    serve({ CONTACT_NAME: 'Ada <& Sons>', CONTACT_EMAIL: 'help@example.com', STORE_URL: 'https://apps.example.com/mandalina' });
    const home = await host.request('GET', '/');
    expect(home.text).toContain('href="mailto:help@example.com"');
    expect(home.text).toContain('href="https://apps.example.com/mandalina"');
    const policy = await host.request('GET', '/privacy');
    expect(policy.text).toContain('Ada &lt;&amp; Sons&gt;, <a href="mailto:help@example.com">');
    expect(policy.text).toContain('Chats you import into a shared project are kept with that project');
  });

  it('puts the address it was reached at on the invite page', async () => {
    const { code } = await start('Home');
    const page = await app.fastify.inject({
      method: 'GET',
      url: `/j/${code}`,
      headers: { host: 'inner:8788', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'mandalina.example.com' },
    });
    expect(page.payload).toContain(encodeURIComponent('https://mandalina.example.com'));
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
  });
});

it('reads a token however the header is written', () => {
  for (const header of ['Bearer a.b', ' bearer   a.b ']) expect(bearerToken(header)).toBe('a.b');
  for (const header of [undefined, null, '', 'a.b', 'Basic a.b', 'Bearer']) expect(bearerToken(header)).toBeUndefined();
});
