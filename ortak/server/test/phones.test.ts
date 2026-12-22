import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../shared/src/client.js';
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

describe.each(['which it was told', 'which it was not told'])('a server put back from its backup, %s', (told) => {
  const isTold = told === 'which it was told';
  let folder = '';
  let file = '';
  let port = 0;
  let ada: Phone;
  let deniz: Phone;

  const start = async (): Promise<void> => {
    app = buildApp(loadConfig({ DB_PATH: file, LINK_PREVIEWS: 'false' } as never));
    await app.fastify.listen({ port, host: '127.0.0.1' });
    port = (app.fastify.server.address() as AddressInfo).port;
    // The first request goes out on the connection that was closed just now.
    while (!(await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)));
  };
  const backUp = async (): Promise<void> => {
    await app.close();
    copyFileSync(file, `${file}.backup`);
    await start();
  };
  const putBack = async (): Promise<void> => {
    await app.close();
    for (const rest of ['-wal', '-shm']) rmSync(file + rest, { force: true });
    copyFileSync(`${file}.backup`, file);
    await start();
    if (isTold) app.ctx.sync.putBack();
  };
  const write = async (phone: Phone, id: string, title = id): Promise<void> => {
    phone.edit('notes', { id, title, body: '' });
    await phone.sync();
  };
  /** Other things that are done in the meantime, so that the phones notice. */
  const goOn = async (phone: Phone): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      phone.edit('tasks', { id: `other-${i}`, title: `Other ${i}`, done: false });
      await phone.sync();
    }
  };
  const allSync = async (...phones: Phone[]): Promise<void> => {
    for (const phone of [...phones, ...phones, ...phones]) await phone.sync();
    for (const phone of phones) expect(pendingCount(phone.active)).toBe(0);
  };

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'ortak-'));
    file = join(folder, 'ortak.db');
    port = 0;
    await app.close();
    await start();
    const serverUrl = `http://127.0.0.1:${port}`;
    [ada, deniz] = [await Phone.bought(), await Phone.bought()];
    ada.projects.start('Home');
    await ada.projects.share(ada.active.id, { serverUrl, userName: 'Ada' });
    await deniz.projects.join({ serverUrl, inviteCode: ada.active.share!.inviteCode, userName: 'Deniz' });
  });
  afterEach(() => {
    for (const { projects } of [ada, deniz]) for (const { id } of projects.all) projects.forget(id);
    rmSync(folder, { recursive: true });
  });

  it('gets back from the phones what the backup did not have', async () => {
    await write(ada, 'old');
    await write(deniz, 'changed');
    await backUp();
    for (let i = 0; i < 5; i++) await write(i % 2 ? ada : deniz, `lost-${i}`);
    await write(ada, 'changed', 'changed since');
    await deniz.sync();
    await putBack();

    await write(ada, 'new');
    for (const phone of [deniz, ada, deniz, ada]) await phone.sync();
    const ece = await Phone.bought();
    const { serverUrl, inviteCode } = ada.active.share!;
    await ece.projects.join({ serverUrl, inviteCode, userName: 'Ece' });
    const author = deniz.active.user.id;
    for (const phone of [ada, deniz, ece]) {
      expect(phone.titles('notes')).toEqual(['changed since', 'lost-0', 'lost-1', 'lost-2', 'lost-3', 'lost-4', 'new', 'old']);
      expect(phone.active.entities.notes['lost-0']!.createdBy).toBe(author);
      expect(pendingCount(phone.active)).toBe(0);
    }
    for (const { id } of ece.projects.all) ece.projects.forget(id);
  });

  it.each(['before', 'after'])('keeps what one has written since, and another %s that without knowing of it', async (when) => {
    ada.edit('notes', { id: 'note', title: 'Packing', body: 'Tent' });
    await ada.sync();
    await deniz.sync();
    await backUp();

    if (when === 'before') ada.edit('notes', { id: 'note', body: 'Tent\nSun cream' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await goOn(deniz);
    deniz.edit('notes', { id: 'note', body: 'Tent\nPassports' });
    await deniz.sync();
    await putBack();
    if (when === 'after') {
      await ada.sync();
      ada.edit('notes', { id: 'note', body: 'Tent\nSun cream' });
    }

    await allSync(ada, deniz);
    expect(ada.note('note')).toBe('Tent\nSun cream\nPassports');
    expect(deniz.note('note')).toBe(ada.note('note'));
  });

  it('keeps what somebody has written since, even if it was started once more', async () => {
    ada.edit('notes', { id: 'note', title: 'Packing', body: 'Tent' });
    await allSync(ada, deniz);
    await backUp();
    await goOn(ada);
    ada.edit('notes', { id: 'note', body: 'Tent\nSun cream' });
    await ada.sync();
    await putBack();

    await deniz.sync();
    deniz.edit('notes', { id: 'note', body: 'Tent\nPassports' });
    await deniz.sync();
    await app.close();
    await start();

    await allSync(ada, deniz);
    for (const phone of [ada, deniz]) expect(phone.note('note')).toBe('Tent\nSun cream\nPassports');
  });

  it('keeps what one has put together from a note that another goes on writing from before', async () => {
    const { serverUrl, inviteCode } = ada.active.share!;
    const ece = await Phone.bought();
    await ece.projects.join({ serverUrl, inviteCode, userName: 'Ece' });
    ada.edit('notes', { id: 'note', title: 'Packing', body: 'Tent' });
    await allSync(ada, deniz, ece);
    await backUp();

    ada.edit('notes', { id: 'note', body: 'Tent\nPassports' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await goOn(ece);
    ece.edit('notes', { id: 'note', body: 'Tent\nSun cream' });
    await ece.sync();
    await deniz.sync();
    deniz.edit('notes', { id: 'note', body: 'Tent\nSun cream\nRope' });
    await putBack();

    await ada.sync();
    await ece.sync();
    await allSync(deniz, ada, ece);
    for (const phone of [ada, deniz, ece]) {
      expect(String(phone.note('note')).split('\n').sort()).toEqual(['Passports', 'Rope', 'Sun cream', 'Tent']);
    }
  });

  it('keeps what two have written in a note the backup did not have, whoever sends it first', async () => {
    await backUp();
    ada.edit('notes', { id: 'note', title: '', body: 'Tent' });
    ada.edit('tasks', { id: 'task', title: 'Dentist', done: false });
    await ada.sync();
    await deniz.sync();
    ada.reception.offline = true;
    ada.edit('notes', { id: 'note', body: 'Tent\nSun cream' });
    await goOn(deniz);
    deniz.edit('notes', { id: 'note', title: 'Packing', body: 'Tent\nPassports' });
    deniz.edit('tasks', { id: 'task', title: 'Dentist on Friday at 10' });
    await deniz.sync();
    await putBack();

    await deniz.sync();
    ada.reception.offline = false;
    await allSync(ada, deniz);
    for (const phone of [ada, deniz]) {
      expect(phone.titles('notes')).toEqual(['Packing']);
      expect(phone.note('note')).toBe('Tent\nSun cream\nPassports');
      expect(phone.active.entities.tasks.task).toMatchObject({
        title: 'Dentist on Friday at 10',
        createdBy: ada.active.user.id,
      });
    }
  });

  it('does not bring back what was changed or deleted in a note since', async () => {
    ada.edit('notes', { id: 'note', title: 'Packing', body: 'Tent\n☐ Socks\n☐ Hats' });
    ada.edit('notes', { id: 'gone', title: 'Gone', body: 'Never mind' });
    await ada.sync();
    await deniz.sync();
    await backUp();

    await goOn(deniz);
    deniz.edit('notes', { id: 'note', body: 'Tent\n☑ Socks' });
    await deniz.sync();
    await ada.sync();
    deniz.reception.offline = true;
    deniz.edit('notes', { id: 'note', body: 'Tent\n☑ Socks\nPassports' });
    deniz.erase('notes', 'gone');
    await putBack();
    deniz.reception.offline = false;

    await allSync(deniz, ada);
    for (const phone of [ada, deniz]) {
      expect(phone.note('note')).toBe('Tent\n☑ Socks\nPassports');
      expect(phone.titles('notes')).toEqual(['Packing']);
    }
  });

  it('counts the later edit of everything else, whoever has made it', async () => {
    ada.edit('tasks', { id: 'task', title: 'Dentist', done: false });
    await ada.sync();
    await deniz.sync();
    await backUp();

    ada.edit('tasks', { id: 'task', title: 'Dentist?' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    deniz.edit('tasks', { id: 'task', title: 'Dentist on Friday at 10' });
    await deniz.sync();
    await goOn(deniz);
    await putBack();

    await allSync(ada, deniz);
    for (const phone of [ada, deniz]) expect(phone.titles('tasks')).toContain('Dentist on Friday at 10');
    expect(ada.contents).toEqual(deniz.contents);
  });

  it.each(['once', 'twice'])('gets back what a phone had sent %s and not fetched yet', async (times) => {
    await write(deniz, 'note');
    deniz.edit('tasks', { id: 'task', title: 'Paint the kitchen', done: false });
    await allSync(deniz, ada);
    await backUp();
    await goOn(ada);
    ada.reception.beforePullArrives = () => {
      throw new ApiError('No reception', 0);
    };
    ada.edit('tasks', { id: 'task', done: true });
    ada.edit('notes', { id: 'note', body: 'Every word of it' });
    if (times === 'twice') {
      ada.reception.beforePushArrives = () => {
        ada.reception.beforePushArrives = () => undefined;
        throw new ApiError('No reception', 0);
      };
      await ada.sync();
      expect(pendingCount(ada.active)).toBe(2);
    }
    await ada.sync();
    expect(pendingCount(ada.active)).toBe(0);
    await putBack();

    ada.reception.beforePullArrives = () => undefined;
    await allSync(ada, deniz);
    for (const phone of [ada, deniz]) {
      expect(phone.note('note')).toBe('Every word of it');
      expect(phone.active.entities.tasks.task!.done).toBe(true);
    }
  });

  it.runIf(isTold)('tells its phones, even if others have written as much since as was lost', async () => {
    ada.edit('notes', { id: 'note', title: 'Packing', body: 'Tent' });
    await allSync(ada, deniz);
    await backUp();
    ada.edit('notes', { id: 'note', body: 'Tent\nPassports' });
    ada.edit('tasks', { id: 'dentist', title: 'Dentist', done: false });
    await ada.sync();
    await putBack();

    deniz.edit('tasks', { id: 'post', title: 'Post office', done: false });
    await allSync(deniz, ada);
    for (const phone of [ada, deniz]) {
      expect(phone.titles('tasks')).toEqual(['Dentist', 'Post office']);
      expect(phone.note('note')).toBe('Tent\nPassports');
    }
  });

  it.each(['put back', 'said to be put back'])('tells a phone that was off while it was %s twice', async (again) => {
    ada.edit('tasks', { id: 'gone', title: 'Deleted since', done: false });
    await allSync(ada, deniz);
    await backUp();
    ada.erase('tasks', 'gone');
    await goOn(ada);
    deniz.edit('tasks', { id: 'plumber', title: 'Book the plumber', done: false });
    await allSync(deniz);
    await putBack();
    await goOn(ada);
    if (again === 'put back') await putBack();
    else app.ctx.sync.putBack();
    await goOn(ada);

    await allSync(deniz, ada);
    for (const phone of [ada, deniz]) {
      expect(phone.titles('tasks')).toEqual(expect.arrayContaining(['Book the plumber', 'Deleted since']));
    }
    expect(ada.contents).toEqual(deniz.contents);
  });

  it.each([false, true])('tells whoever has only sent something since the backup (old answers: %s)', async (oldServer) => {
    for (const phone of [ada, deniz]) phone.reception.oldServer = oldServer;
    await write(ada, 'old');
    await allSync(ada, deniz);
    await backUp();
    ada.reception.beforePullArrives = () => {
      throw new ApiError('No reception', 0);
    };
    ada.edit('tasks', { id: 'plumber', title: 'Book the plumber', done: false });
    ada.erase('notes', 'old');
    await ada.sync();
    expect(pendingCount(ada.active)).toBe(0);
    await goOn(deniz);
    await putBack();

    await allSync(deniz);
    ada.reception.beforePullArrives = () => undefined;
    ada.edit('tasks', { id: 'later', title: 'Pay the plumber', done: false });
    await allSync(ada, deniz);
    const { serverUrl, inviteCode } = ada.active.share!;
    const ece = await Phone.bought();
    await ece.projects.join({ serverUrl, inviteCode, userName: 'Ece' });
    for (const phone of [ada, deniz, ece]) {
      expect(phone.titles('tasks')).toEqual(expect.arrayContaining(['Book the plumber', 'Pay the plumber']));
      expect(phone.contents).toEqual(ece.contents);
    }
  });

  it('gets back what somebody had added who has left since', async () => {
    const { serverUrl, inviteCode } = ada.active.share!;
    const [ece, finn] = [await Phone.bought(), await Phone.bought()];
    await ece.projects.join({ serverUrl, inviteCode, userName: 'Ece' });
    await backUp();
    await write(ece, 'speech');
    await ece.projects.leave(ece.active.id, false);
    await allSync(ada, deniz);
    await goOn(ada);
    await putBack();

    await allSync(deniz, ada);
    await finn.projects.join({ serverUrl, inviteCode, userName: 'Finn' });
    for (const phone of [ada, deniz, finn]) {
      expect(phone.titles('notes')).toEqual(['speech']);
      expect(phone.contents).toEqual(ada.contents);
    }
  });

  it('gets back what somebody had added who only joined after the backup, once they have joined again', async () => {
    await write(ada, 'old');
    await backUp();
    const { serverUrl, inviteCode } = ada.active.share!;
    const invite = { serverUrl, inviteCode, userName: 'Ece' };
    const ece = await Phone.bought();
    await ece.projects.join(invite);
    const before = ece.active.user.id;
    await write(ece, 'speech');
    ece.edit('tasks', { id: 'plumber', title: 'Book the plumber', assigneeId: before });
    ece.edit('trips', { id: 'trip', name: 'Trip', currency: 'EUR' });
    ece.edit('tripMembers', { id: 'on-it', tripId: 'trip', userId: before, name: 'Ece', color: '#111111' });
    await goOn(ece);
    await allSync(ada, deniz);
    await write(ada, 'new');
    await ece.sync();
    await putBack();

    await allSync(ada, deniz);
    await ece.sync();
    expect(ece.link.shutOut).toBe(true);
    await ece.projects.join(invite);
    const now = ece.active.user.id;
    expect(now).not.toBe(before);
    await allSync(ece, ada, deniz);
    for (const phone of [ece, ada, deniz]) {
      expect(phone.titles('notes')).toEqual(['new', 'old', 'speech']);
      expect(phone.active.entities.notes.speech!.createdBy).toBe(now);
      expect(phone.active.entities.tasks.plumber).toMatchObject({ title: 'Book the plumber', assigneeId: now });
      expect(phone.active.entities.tripMembers['on-it']).toMatchObject({ userId: now });
    }
    for (const { id } of ece.projects.all) ece.projects.forget(id);
  });

  it('lets everybody in again who came while it had been started without its data', async () => {
    await write(ada, 'old');
    await deniz.sync();
    await backUp();
    await write(ada, 'new');
    await app.close();
    for (const rest of ['', '-wal', '-shm']) rmSync(file + rest, { force: true });
    await start();
    for (const phone of [ada, deniz]) {
      await phone.sync();
      expect(phone.link.shutOut).toBe(true);
    }
    ada.edit('notes', { id: 'meanwhile', title: 'meanwhile', body: '' });
    await putBack();

    // The next time the app is opened, or by the invite they still have.
    ada.watch();
    const { serverUrl, inviteCode } = deniz.active.share!;
    await deniz.projects.join({ serverUrl, inviteCode, userName: 'Deniz' });
    await vi.waitFor(() => expect(ada.link).toMatchObject({ shutOut: false, online: true }));
    ada.lookAway();
    await allSync(ada, deniz);
    for (const phone of [ada, deniz]) {
      expect(phone.active.members.map(({ name }) => name)).toEqual(['Ada', 'Deniz']);
      expect(phone.titles('notes')).toEqual(['meanwhile', 'new', 'old']);
    }
  });
});
