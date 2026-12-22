/**
 * What a shared project does, whoever serves it.
 *
 * Run once against the Node server and once against the hosted service (see
 * ../../cloud/test). The app cannot tell the two apart, and this is what keeps
 * it that way.
 */

import { describe, expect, it } from 'vitest';

export interface HostUnderTest {
  request(
    method: string,
    path: string,
    options?: { token?: string; body?: unknown },
  ): Promise<{ status: number; body: any; text: string }>;
}

interface Person {
  token: string;
  id: string;
}

let clock = 1_000;
/** Edits need rising timestamps, as they would have on a phone. */
const tick = (): number => ++clock;

const note = (id: string, title: string, body = '') => ({ id, updatedAt: tick(), deleted: false, title, body });

export function projectContract(host: HostUnderTest): void {
  async function start(name = 'Home', userName = 'Ada'): Promise<Person & { code: string; spaceId: string }> {
    const { status, body } = await host.request('POST', '/api/spaces', { body: { spaceName: name, userName } });
    expect(status).toBe(201);
    return { token: body.token, id: body.user.id, code: body.space.inviteCode, spaceId: body.space.id };
  }

  async function join(code: string, userName = 'Deniz'): Promise<Person> {
    const { status, body } = await host.request('POST', '/api/spaces/join', {
      body: { inviteCode: code, userName },
    });
    expect(status).toBe(201);
    return { token: body.token, id: body.user.id };
  }

  const push = (who: Person, changes: Record<string, unknown[]>) =>
    host.request('POST', '/api/sync', { token: who.token, body: { changes } });
  const pull = async (who: Person, since = 0) =>
    (await host.request('GET', `/api/sync?since=${since}`, { token: who.token })).body;
  const names = (body: { members: { name: string }[] }) => body.members.map((m) => m.name).sort();

  describe('starting and joining', () => {
    it('starts a project and lets someone in with the code', async () => {
      const ada = await start('Home');
      const deniz = await join(ada.code);
      const me = await host.request('GET', '/api/me', { token: deniz.token });
      expect(me.status).toBe(200);
      expect(me.body.space).toMatchObject({ name: 'Home', baseCurrency: 'EUR', inviteCode: ada.code });
      expect(names(me.body)).toEqual(['Ada', 'Deniz']);
      expect(me.body.features).toContain('leave');
    });

    it('accepts the code however it was retyped', async () => {
      const { code } = await start();
      await join(` ${code.toLowerCase().replace('-', '')} `);
    });

    it('says no to a code that leads nowhere', async () => {
      for (const inviteCode of ['ZZZZ-ZZZZ', 'nonsense', 'AB']) {
        const { status, body } = await host.request('POST', '/api/spaces/join', {
          body: { inviteCode, userName: 'X' },
        });
        expect([status, body.error]).toEqual([404, 'not_found']);
      }
    });

    it('needs a name for the project and for the person', async () => {
      const bad = [{}, { spaceName: 'Home' }, { spaceName: '  ', userName: 'Ada' }, { spaceName: 'x'.repeat(101), userName: 'Ada' }];
      for (const body of bad) {
        const response = await host.request('POST', '/api/spaces', { body });
        expect([response.status, response.body.error]).toEqual([400, 'invalid_request']);
      }
    });

    it('keeps the currency it is given', async () => {
      const { body } = await host.request('POST', '/api/spaces', {
        body: { spaceName: 'Ev', userName: 'Ada', baseCurrency: 'try' },
      });
      expect(body.space.baseCurrency).toBe('TRY');
    });

    it('stops an old code from working once it is replaced', async () => {
      const ada = await start();
      const { body } = await host.request('POST', '/api/spaces/rotate-invite', { token: ada.token });
      expect(body.inviteCode).not.toBe(ada.code);
      const late = await host.request('POST', '/api/spaces/join', { body: { inviteCode: ada.code, userName: 'X' } });
      expect(late.status).toBe(404);
      await join(body.inviteCode);
    });

    it('has a page behind the invite link', async () => {
      const { code } = await start();
      const page = await host.request('GET', `/j/${code}`);
      expect(page.status).toBe(200);
      expect(page.text).toContain(code);
      expect(page.text).toContain(`ortak://join?code=${code}&amp;server=http`);
      expect((await host.request('GET', '/j/%3Cscript%3E')).status).toBe(404);
    });

    it('limits how many people a leaked code can let in', async () => {
      const { code } = await start();
      for (let i = 0; i < 19; i++) await join(code, `Person ${i}`);
      const extra = await host.request('POST', '/api/spaces/join', { body: { inviteCode: code, userName: 'One more' } });
      expect([extra.status, extra.body.error]).toEqual([409, 'project_full']);
    });

    it('lets a phone try again without making two people of its owner', async () => {
      const ada = await start();
      const attempt = `try-${ada.id}`;
      const enter = (userName: string) =>
        host.request('POST', '/api/spaces/join', { body: { inviteCode: ada.code, userName, attempt } });

      // The first two answers never arrive.
      const [first, , third] = [await enter('Deniz'), await enter('Deniz'), await enter('Deniz K.')];
      expect(third.status).toBe(201);
      expect(third.body.user).toMatchObject({ id: first.body.user.id, name: 'Deniz K.', color: first.body.user.color });
      expect(names(await pull(ada))).toEqual(['Ada', 'Deniz K.']);
      expect((await host.request('GET', '/api/me', { token: first.body.token })).status).toBe(401);

      // Once their phone has shown up, that attempt opens nothing any more.
      expect((await host.request('GET', '/api/me', { token: third.body.token })).status).toBe(200);
      const later = await enter('Somebody');
      expect(later.body.user.id).not.toBe(first.body.user.id);
      expect((await host.request('GET', '/api/me', { token: third.body.token })).status).toBe(200);
    });

    it('lets them try again even if they were the last to fit in', async () => {
      const { code } = await start();
      for (let i = 0; i < 18; i++) await join(code, `Person ${i}`);
      const body = { inviteCode: code, userName: 'Last', attempt: `try-${code}` };
      expect((await host.request('POST', '/api/spaces/join', { body })).status).toBe(201);
      expect((await host.request('POST', '/api/spaces/join', { body })).status).toBe(201);
      const other = await host.request('POST', '/api/spaces/join', { body: { ...body, attempt: `other-${code}` } });
      expect(other.status).toBe(409);
    });

    it('starts one project for a phone that has to ask twice', async () => {
      const body = { spaceName: 'Home', userName: 'Ada', attempt: `try-${(await start()).id}` };
      const lost = await host.request('POST', '/api/spaces', { body });
      const { status, body: ada } = await host.request('POST', '/api/spaces', { body });
      expect(status).toBe(201);
      expect(ada.space).toEqual(lost.body.space);
      expect(names(await pull(ada))).toEqual(['Ada']);
      await join(ada.space.inviteCode);
      expect((await host.request('POST', '/api/spaces', { body: { ...body, attempt: 'a b' } })).status).toBe(400);
    });
  });

  describe('keeping in step', () => {
    it('carries a change to the other person, and nothing twice', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const { rev } = await pull(deniz);

      const pushed = await push(ada, { notes: [note('n1', 'Boiler')] });
      expect(pushed.body.applied.notes).toEqual(['n1']);

      const news = await pull(deniz, rev);
      expect(news.changes.notes).toMatchObject([{ id: 'n1', title: 'Boiler', createdBy: ada.id }]);
      expect((await pull(deniz, news.rev)).changes).toEqual({});
    });

    it('keeps the later of two edits, whichever arrives first', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const early = note('n1', 'Early');
      const late = note('n1', 'Late');

      await push(ada, { notes: [late] });
      const second = await push(deniz, { notes: [early] });
      expect(second.body).toMatchObject({ applied: {}, stale: { notes: ['n1'] } });
      expect((await pull(ada)).changes.notes[0].title).toBe('Late');
    });

    it('replaces a note only with what was made from it', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const first = note('n1', 'Packing', 'Tent');
      await push(ada, { notes: [first] });
      const second = { ...note('n1', 'Packing', 'Tent, 2 people'), basedOn: first.updatedAt };
      const other = { ...note('n1', 'Packing', 'Tent, hats'), basedOn: first.updatedAt };

      expect((await push(ada, { notes: [second] })).body).toMatchObject({ applied: { notes: ['n1'] }, conflicts: {} });
      expect((await push(deniz, { notes: [other] })).body).toMatchObject({ applied: {}, stale: {}, conflicts: { notes: ['n1'] } });
      expect((await pull(ada)).changes.notes).toMatchObject([{ body: 'Tent, 2 people' }]);

      // Sent again because no answer came, that is no disagreement.
      expect((await push(ada, { notes: [second] })).body).toMatchObject({ applied: {}, conflicts: {} });
      const both = { ...note('n1', 'Packing', 'Tent, 2 people, hats'), basedOn: second.updatedAt };
      expect((await push(deniz, { notes: [both] })).body).toMatchObject({ applied: { notes: ['n1'] }, conflicts: {} });

      // Written in the same moment, and still not the same.
      const twin = { ...both, body: 'Tent, 2 people, hats, keys', basedOn: second.updatedAt };
      expect((await push(ada, { notes: [twin] })).body).toMatchObject({ applied: {}, conflicts: { notes: ['n1'] } });

    });

    it('deletes a note only the way it was, and brings it back only for whoever knows', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const first = note('n1', 'Packing', 'Tent');
      const second = { ...note('n1', 'Packing', 'Tent, hats'), basedOn: first.updatedAt };
      await push(ada, { notes: [first] });
      await push(deniz, { notes: [second] });

      const deleted = (basedOn: number) => ({ id: 'n1', updatedAt: tick(), deleted: true, basedOn });
      expect((await push(ada, { notes: [deleted(first.updatedAt)] })).body).toMatchObject({
        applied: {}, stale: {}, conflicts: { notes: ['n1'] },
      });
      const gone = deleted(second.updatedAt);
      expect((await push(ada, { notes: [gone] })).body).toMatchObject({ applied: { notes: ['n1'] }, conflicts: {} });
      // Two people can delete the same note.
      expect((await push(deniz, { notes: [deleted(first.updatedAt)] })).body.conflicts).toEqual({});

      const late = { ...note('n1', 'Packing', 'Tent, keys'), basedOn: second.updatedAt };
      expect((await push(deniz, { notes: [late] })).body).toMatchObject({
        applied: {}, stale: {}, conflicts: { notes: ['n1'] },
      });
      const { updatedAt: basedOn } = (await pull(deniz)).changes.notes[0];
      expect((await push(deniz, { notes: [{ ...late, updatedAt: tick(), basedOn }] })).body.applied).toEqual({ notes: ['n1'] });
      expect((await pull(ada)).changes.notes).toMatchObject([{ body: 'Tent, keys', deleted: false }]);
    });

    it('does not make anyone pull for a push that changed nothing', async () => {
      const ada = await start();
      const record = note('n1', 'Once');
      const first = await push(ada, { notes: [record] });
      const again = await push(ada, { notes: [record] });
      expect(again.body.rev).toBe(first.body.rev);
    });

    it('takes the good records of a batch and names the bad ones', async () => {
      const ada = await start();
      const { body } = await push(ada, {
        notes: [note('good', 'Fine'), { id: 'no spaces allowed', updatedAt: 1 }],
        tasks: [{ id: 't1', updatedAt: tick(), deleted: false }],
      });
      expect(body.applied).toEqual({ notes: ['good'] });
      expect(body.errors.map((e: { kind: string }) => e.kind)).toEqual(['notes', 'tasks']);
    });

    it('refuses what the other phones could not show', async () => {
      const ada = await start();
      const row = (id: string, fields: object) => ({ id, updatedAt: tick(), deleted: false, ...fields });
      const expense = (id: string, splits: unknown) =>
        row(id, { tripId: 'trip', description: 'Ferry', amountCents: 100, currency: 'EUR', paidBy: 'm', spentAt: 1, splits });
      const chore = (id: string, history: unknown) => row(id, { title: 'Bins', nextDueAt: 1, history });
      const { body } = await push(ada, {
        events: [
          row('no-date', { title: 'Party', startsAt: 1e18, endsAt: 1e18 }),
          row('fine', { title: 'Party', startsAt: Date.UTC(2027, 0), endsAt: Date.UTC(2027, 0, 2) }),
        ],
        notes: [
          row('huge', { title: 'x', updatedAt: 1e300 }),
          row('later', { title: 'x', updatedAt: Date.UTC(2200, 0) }),
          row('tags', { title: 'x', tags: [{}] }),
        ],
        chores: [chore('nothing', [null]), chore('no-list', 'x'), chore('no-time', [{ by: 'a', at: 'x' }]), chore('done', [{ by: ada.id, at: 5 }])],
        expenses: [expense('nobody', [null]), expense('no-share', [{ memberId: 'm', amountCents: 'x' }]), expense('split', [{ memberId: 'm', weight: 1 }])],
      });
      expect(body.applied).toEqual({ events: ['fine'], chores: ['done'], expenses: ['split'] });
      expect(body.errors.map((e: { id: string }) => e.id).sort()).toEqual([
        'huge', 'later', 'no-date', 'no-list', 'no-share', 'no-time', 'nobody', 'nothing', 'tags',
      ]);
      const { changes } = await pull(ada);
      expect(changes.chores).toMatchObject([{ history: [{ by: ada.id, at: 5 }] }]);
      expect(changes.expenses).toMatchObject([{ splits: [{ memberId: 'm', weight: 1 }] }]);
    });

    it('refuses something that is not a set of changes', async () => {
      const ada = await start();
      for (const body of [{}, { changes: [] }, { changes: { notes: 'x' } }, null]) {
        const response = await host.request('POST', '/api/sync', { token: ada.token, body });
        expect(response.status).toBe(400);
      }
    });

    it('brings the people and the project’s name along with every pull', async () => {
      const ada = await start('Home');
      const before = await pull(ada);
      expect(names(before)).toEqual(['Ada']);

      const deniz = await join(ada.code);
      const after = await pull(ada, before.rev);
      expect(after.rev).toBeGreaterThan(before.rev);
      expect(names(after)).toEqual(['Ada', 'Deniz']);

      await host.request('POST', '/api/me', { token: deniz.token, body: { name: 'Deniz K.' } });
      await host.request('POST', '/api/spaces/rename', { token: deniz.token, body: { name: 'Our home' } });
      const renamed = await pull(ada, after.rev);
      expect(names(renamed)).toEqual(['Ada', 'Deniz K.']);
      expect(renamed.space.name).toBe('Our home');
    });

    it('forgets what a deleted record said', async () => {
      const ada = await start();
      await push(ada, { notes: [note('n1', 'Secret', 'The safe code is 1234')] });
      // Older apps send the whole record along with the deletion.
      await push(ada, { notes: [{ ...note('n1', 'Secret', 'The safe code is 1234'), deleted: true }] });
      const { changes } = await pull(ada);
      expect(changes.notes).toMatchObject([{ id: 'n1', deleted: true, title: '', body: '' }]);
      expect(JSON.stringify(changes)).not.toContain('1234');
    });

    it('moves a big project over in several pushes', async () => {
      const ada = await start();
      const rows = Array.from({ length: 1200 }, (_, i) => note(`n${i}`, `Note ${i}`));
      for (let i = 0; i < rows.length; i += 400) {
        expect((await push(ada, { notes: rows.slice(i, i + 400) })).status).toBe(200);
      }
      const arrived = new Set<string>();
      for (let since = 0, more = true; more; ) {
        const page = await pull(ada, since);
        for (const { id } of page.changes.notes) arrived.add(id);
        expect(page.rev).toBeGreaterThan(since);
        since = page.rev;
        more = page.more;
      }
      expect(arrived.size).toBe(rows.length);
    });
  });

  describe('keeping projects apart', () => {
    it('gives each token one project and nothing else', async () => {
      const home = await start('Home');
      const work = await start('Work');
      await push(home, { notes: [note('home-note', 'Ours')] });
      await push(work, { notes: [note('work-note', 'Theirs')] });
      expect((await pull(home)).changes.notes.map((n: { id: string }) => n.id)).toEqual(['home-note']);
      expect((await pull(work)).changes.notes.map((n: { id: string }) => n.id)).toEqual(['work-note']);
    });

    it('turns away a missing, made-up or altered token', async () => {
      const ada = await start();
      const other = await start();
      const secret = ada.token.split('.')[1];
      const tokens = [undefined, 'nonsense', `${ada.spaceId}.${'x'.repeat(43)}`, `${other.spaceId}.${secret}`, `${ada.spaceId}.`, '.', '../x.y'];
      for (const token of tokens) {
        for (const [method, path] of [['GET', '/api/me'], ['GET', '/api/sync'], ['POST', '/api/sync'], ['DELETE', '/api/me']] as const) {
          const response = await host.request(method, path, { token, body: method === 'POST' ? { changes: {} } : undefined });
          expect([token, path, response.status]).toEqual([token, path, 401]);
        }
      }
    });

    it('does not answer to routes that do not exist', async () => {
      const ada = await start();
      expect((await host.request('GET', '/api/everything', { token: ada.token })).status).toBe(404);
      expect((await host.request('PUT', '/api/sync', { token: ada.token, body: {} })).status).toBe(404);
    });
  });

  describe('leaving', () => {
    const busy = (id: string, ownerId: string) => ({
      id, updatedAt: tick(), deleted: false, ownerId, startsAt: 1, endsAt: 2, label: 'Therapy',
    });

    it('locks the door behind the person but keeps what they added', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      await push(deniz, { notes: [note('n1', 'From Deniz')], busyBlocks: [busy('b1', deniz.id)] });

      const left = await host.request('DELETE', '/api/me', { token: deniz.token });
      expect(left.body).toEqual({ ok: true, projectDeleted: false });
      expect((await host.request('GET', '/api/me', { token: deniz.token })).status).toBe(401);

      const seen = await pull(ada);
      expect(names(seen)).toEqual(['Ada']);
      expect(seen.changes.notes).toMatchObject([{ title: 'From Deniz', deleted: false }]);
      // Read out of a private calendar, so it goes whatever they choose.
      expect(seen.changes.busyBlocks).toMatchObject([{ id: 'b1', deleted: true, label: null }]);
    });

    it('takes everything they added along when they ask for that', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      await push(ada, { notes: [note('from-ada', 'Mine')] });
      await push(deniz, { notes: [note('from-deniz', 'Private thought')], tasks: [{ id: 't1', updatedAt: tick(), deleted: false, title: 'Call' }] });
      const { rev } = await pull(ada);

      await host.request('DELETE', '/api/me?content=remove', { token: deniz.token });
      const news = await pull(ada, rev);
      expect(news.changes.notes).toMatchObject([{ id: 'from-deniz', deleted: true, title: '' }]);
      expect(news.changes.tasks).toMatchObject([{ id: 't1', deleted: true }]);
      expect((await pull(ada)).changes.notes.find((n: { id: string }) => n.id === 'from-ada').title).toBe('Mine');
    });

    it('leaves the others what they have worked on as well', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const list = note('list', 'Packing', 'Tent');
      await push(ada, { notes: [list, note('own', 'Diary')], tasks: [{ id: 't1', updatedAt: tick(), deleted: false, title: 'Call' }] });
      await push(ada, { notes: [{ ...note('own', 'Diary', 'More'), basedOn: undefined }] });
      await push(deniz, { notes: [note('list', 'Packing', 'Tent, hats')] });
      await push(ada, { notes: [note('list', 'Packing', 'Tent, hats, keys')] });
      await push(deniz, { tasks: [{ id: 't1', updatedAt: tick(), deleted: false, title: 'Call', done: true }] });

      await host.request('DELETE', '/api/me?content=remove', { token: ada.token });
      const { changes } = await pull(deniz);
      expect(changes.notes.filter((n: { deleted: boolean }) => !n.deleted)).toMatchObject([{ id: 'list', body: 'Tent, hats, keys' }]);
      expect(changes.tasks).toMatchObject([{ id: 't1', done: true, deleted: false }]);
      expect(JSON.stringify(changes)).not.toContain('changedByOthers');
    });

    it('leaves the others a ledger they have entered something in', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const row = (id: string, fields: object) => ({ id, updatedAt: tick(), deleted: false, ...fields });
      const pot = (id: string) => ({
        trips: [row(id, { name: id, currency: 'EUR' })],
        tripMembers: ['Ada', 'Deniz'].map((name) => row(`${id}-${name}`, { tripId: id, name })),
      });
      const paid = (id: string, tripId: string, name: string) =>
        row(id, { tripId, description: id, amountCents: 100, currency: 'EUR', paidBy: `${tripId}-${name}`, spentAt: 1, splits: [] });

      for (const id of ['together', 'settled', 'own']) await push(ada, pot(id));
      await push(ada, { expenses: [paid('a', 'together', 'Ada'), paid('b', 'settled', 'Ada'), paid('c', 'own', 'Ada')] });
      await push(deniz, {
        expenses: [paid('d', 'together', 'Deniz')],
        settlements: [row('s', { tripId: 'settled', fromMemberId: 'settled-Deniz', toMemberId: 'settled-Ada', amountCents: 50, currency: 'EUR', settledAt: 1 })],
      });

      await host.request('DELETE', '/api/me?content=remove', { token: ada.token });
      const { changes } = await pull(deniz);
      const left = (kind: string) =>
        changes[kind].filter((r: { deleted: boolean }) => !r.deleted).map((r: { id: string }) => r.id).sort();
      expect(left('trips')).toEqual(['settled', 'together']);
      expect(left('tripMembers')).toEqual(['settled-Ada', 'settled-Deniz', 'together-Ada', 'together-Deniz']);
      expect(left('expenses')).toEqual(['a', 'b', 'd']);
      expect(left('settlements')).toEqual(['s']);
    });

    it('outlives a phone whose clock runs ahead', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      const future = Date.now() + 3600_000;
      await push(deniz, { notes: [{ ...note('n1', 'From tomorrow'), updatedAt: future }] });
      await host.request('DELETE', '/api/me?content=remove', { token: deniz.token });
      // The same edit arriving again must not bring it back.
      const retry = await push(ada, { notes: [{ ...note('n1', 'From tomorrow'), updatedAt: future }] });
      expect(retry.body.stale).toEqual({ notes: ['n1'] });
    });

    it('deletes the project when the last person goes', async () => {
      const ada = await start();
      await push(ada, { notes: [note('n1', 'Gone')] });
      const left = await host.request('DELETE', '/api/me', { token: ada.token });
      expect(left.body).toEqual({ ok: true, projectDeleted: true });
      expect((await host.request('GET', '/api/sync', { token: ada.token })).status).toBe(401);
      const late = await host.request('POST', '/api/spaces/join', { body: { inviteCode: ada.code, userName: 'X' } });
      expect(late.status).toBe(404);
    });

    it('lets anyone tidy away someone who is not there any more', async () => {
      const ada = await start();
      const oldPhone = await join(ada.code, 'Ada (old phone)');
      const removed = await host.request('DELETE', `/api/members/${oldPhone.id}`, { token: ada.token });
      expect(removed.status).toBe(200);
      expect(names(await pull(ada))).toEqual(['Ada']);
      expect((await host.request('GET', '/api/me', { token: oldPhone.token })).status).toBe(401);
      expect((await host.request('DELETE', `/api/members/${oldPhone.id}`, { token: ada.token })).status).toBe(404);
    });

    it('cannot reach into somebody else’s project', async () => {
      const ada = await start();
      const stranger = await start();
      const attempt = await host.request('DELETE', `/api/members/${ada.id}`, { token: stranger.token });
      expect(attempt.status).toBe(404);
      expect(names(await pull(ada))).toEqual(['Ada']);
    });
  });

  describe('ledgers', () => {
    const row = (id: string, fields: object) => ({ id, updatedAt: tick(), deleted: false, ...fields });
    const paid = (id: string) =>
      row(id, { tripId: 'trip', description: id, amountCents: 100, currency: 'EUR', paidBy: 'm1', spentAt: 1, splits: [] });

    it('go with everything that is in them', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      await push(ada, {
        trips: [row('trip', { name: 'Sardinia', currency: 'EUR' }), row('home', { name: 'Home', currency: 'EUR' })],
        tripMembers: [row('m1', { tripId: 'trip', name: 'Ada' }), row('m2', { tripId: 'home', name: 'Ada' })],
      });
      await push(deniz, { expenses: [paid('ferry')] });
      const { rev } = await pull(deniz);

      // Whoever deletes it does not know of the ferry yet, or has an older app.
      await push(ada, { trips: [{ id: 'trip', updatedAt: tick(), deleted: true }] });
      const { changes } = await pull(deniz, rev);
      const gone = (kind: string) => changes[kind].map((r: { id: string; deleted: boolean }) => [r.id, r.deleted]);
      expect([gone('trips'), gone('tripMembers'), gone('expenses')]).toEqual([[['trip', true]], [['m1', true]], [['ferry', true]]]);
      expect(changes.expenses[0]).toMatchObject({ description: '', amountCents: 0 });
    });

    it('take nothing more once they are gone', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      await push(ada, { trips: [row('trip', { name: 'Sardinia', currency: 'EUR' })], tripMembers: [row('m1', { tripId: 'trip', name: 'Ada' })] });
      await push(ada, { trips: [{ id: 'trip', updatedAt: tick(), deleted: true }] });

      const late = await push(deniz, { trips: [row('trip', { name: 'Sardinia 2', currency: 'EUR' })], expenses: [paid('ferry')], notes: [note('n1', 'Fine')] });
      expect(late.body.applied).toEqual({ notes: ['n1'] });
      expect(late.body.errors).toMatchObject([
        { kind: 'trips', id: 'trip', message: 'somebody has deleted the ledger it was for' },
        { kind: 'expenses', id: 'ferry', message: 'somebody has deleted the ledger it was for' },
      ]);
      // Deleting something in it, on the other hand, is what has happened anyway.
      expect((await push(deniz, { tripMembers: [{ id: 'm1', updatedAt: tick(), deleted: true }] })).body.errors).toEqual([]);
    });
  });

  describe('who is doing what', () => {
    it('shows and clears what someone is up to', async () => {
      const ada = await start();
      const deniz = await join(ada.code);
      await host.request('POST', '/api/presence', { token: deniz.token, body: { context: 'shopping' } });
      const seen = await host.request('GET', '/api/me', { token: ada.token });
      expect(seen.body.presence).toMatchObject([{ userId: deniz.id, name: 'Deniz', context: 'shopping' }]);

      const cleared = await host.request('POST', '/api/presence', { token: deniz.token, body: { context: '' } });
      expect(cleared.body.entries).toEqual([]);
    });
  });
}
