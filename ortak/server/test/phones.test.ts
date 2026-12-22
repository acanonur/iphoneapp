import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pendingCount } from '../../shared/src/projects.js';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Phone, phonesContract } from './phonesContract.js';

let app: App;
let url = '';

beforeEach(async () => {
  app = buildApp(loadConfig({ DB_PATH: ':memory:', LINK_PREVIEWS: 'false' } as never));
  await app.fastify.listen({ port: 0, host: '127.0.0.1' });
  url = `http://127.0.0.1:${(app.fastify.server.address() as AddressInfo).port}`;
});
afterEach(() => app.close());

describe('two phones and the Node server', () => {
  phonesContract({ url: () => url });
});

describe('a server put back from its backup', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'ortak-'));
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it('gets back from the phones what the backup did not have', async () => {
    const file = join(folder, 'ortak.db');
    const start = async (port = 0): Promise<number> => {
      app = buildApp(loadConfig({ DB_PATH: file, LINK_PREVIEWS: 'false' } as never));
      await app.fastify.listen({ port, host: '127.0.0.1' });
      return (app.fastify.server.address() as AddressInfo).port;
    };
    await app.close();
    const port = await start();
    const serverUrl = `http://127.0.0.1:${port}`;
    const [ada, deniz, ece] = [await Phone.bought(), await Phone.bought(), await Phone.bought()];
    ada.projects.start('Home');
    await ada.projects.share(ada.active.id, { serverUrl, userName: 'Ada' });
    const { inviteCode } = ada.active.share!;
    await deniz.projects.join({ serverUrl, inviteCode, userName: 'Deniz' });
    const write = async (phone: Phone, id: string, title = id): Promise<void> => {
      phone.edit('notes', { id, title, body: '' });
      await phone.sync();
    };
    await write(ada, 'old');
    await write(deniz, 'changed');
    await app.close();
    copyFileSync(file, `${file}.backup`);

    await start(port);
    for (let i = 0; i < 5; i++) await write(i % 2 ? ada : deniz, `lost-${i}`);
    await write(ada, 'changed', 'changed since');
    await deniz.sync();
    await app.close();
    for (const rest of ['-wal', '-shm']) rmSync(file + rest, { force: true });
    copyFileSync(`${file}.backup`, file);
    await start(port);

    await write(ada, 'new');
    for (const phone of [deniz, ada, deniz, ada]) await phone.sync();
    await ece.projects.join({ serverUrl, inviteCode, userName: 'Ece' });
    const author = deniz.active.user.id;
    for (const phone of [ada, deniz, ece]) {
      expect(phone.titles('notes')).toEqual(['changed since', 'lost-0', 'lost-1', 'lost-2', 'lost-3', 'lost-4', 'new', 'old']);
      expect(phone.active.entities.notes['lost-0']!.createdBy).toBe(author);
      expect(pendingCount(phone.active)).toBe(0);
    }
    for (const { projects } of [ada, deniz, ece]) for (const { id } of projects.all) projects.forget(id);
  });
});
