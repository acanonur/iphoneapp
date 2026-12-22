/**
 * Two phones and a server, all of it the real code.
 *
 * What the app does when it shares a project, run once against the Node server
 * and once against the hosted service (see ../../cloud/test). Only the phone's
 * storage and its reception are stand-ins.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ProjectClient, type PullAnswer, type PushAnswer, type Session } from '../../shared/src/client.js';
import { Documents } from '../../shared/src/documents.js';
import { deletePayment, guestFor, participantFor, payDebt, renameOnLedgers } from '../../shared/src/ledger.js';
import { LiveProjects } from '../../shared/src/live.js';
import { Projects, pendingCount, type Project } from '../../shared/src/projects.js';
import { summarizeTrip } from '../../shared/src/split.js';
import type { EntityKind, Expense, Settlement, TripMember } from '../../shared/src/types.js';
import { Folder } from '../../shared/test/folder.js';

let nextId = 0;

/** Reception that can be lost, and answers that can be held up on the way. */
class Reception {
  offline = false;
  /** Everything this phone has sent, for checking what it has not. */
  readonly sent: string[] = [];
  beforePushArrives: () => void | Promise<void> = () => undefined;
  beforePullArrives: () => void | Promise<void> = () => undefined;
  /** Answer like a server from before pulls carried the project along. */
  oldServer = false;
  /** How often this phone has asked for news. */
  pulls = 0;
  /** Everything gets there, and nothing comes back. */
  losesAnswers = false;
  /** What let this phone into projects, answered or not. */
  readonly tokens: string[] = [];

  client(serverUrl: string, token: string | null): ProjectClient {
    const reception = this;
    const check = (): void => {
      if (reception.offline) throw new ApiError('No reception', 0);
    };
    const back = (session: Session): Session => {
      reception.tokens.push(session.token);
      if (reception.losesAnswers) throw new ApiError('No reception', 0);
      return session;
    };
    return new (class extends ProjectClient {
      override async createSpace(input: Parameters<ProjectClient['createSpace']>[0]) {
        check();
        reception.sent.push(JSON.stringify(input));
        return back(await super.createSpace(input));
      }
      override async joinSpace(input: Parameters<ProjectClient['joinSpace']>[0]) {
        check();
        reception.sent.push(JSON.stringify(input));
        return back(await super.joinSpace(input));
      }
      override async leave(removeMine: boolean) {
        check();
        return super.leave(removeMine);
      }
      override async push(changes: Partial<Record<EntityKind, unknown[]>>): Promise<PushAnswer> {
        check();
        reception.sent.push(JSON.stringify(changes));
        const answer = await super.push(changes);
        await reception.beforePushArrives();
        return answer;
      }
      override async pull(...question: Parameters<ProjectClient['pull']>): Promise<PullAnswer> {
        check();
        reception.pulls++;
        const answer = await super.pull(...question);
        await reception.beforePullArrives();
        if (!reception.oldServer) return answer;
        const { rev, serverTime, changes } = answer;
        return { rev, serverTime, changes };
      }
    })(serverUrl, token);
  }
}

export class Phone {
  readonly folder = new Folder();
  readonly reception = new Reception();
  projects!: Projects;

  static async bought(): Promise<Phone> {
    const phone = new Phone();
    await phone.restart();
    return phone;
  }

  /** Another phone, set up from this one's backup. */
  async copy(): Promise<Phone> {
    this.projects.flush();
    const phone = new Phone();
    for (const [name, text] of this.folder.contents) phone.folder.write(name, text);
    await phone.restart();
    return phone;
  }

  /** What a screen does when something changes. */
  onChange: () => void = () => undefined;
  private live: LiveProjects | null = null;

  /** Have the app on screen, so that it is told when there is something new. */
  watch(): void {
    this.live = new LiveProjects(this.projects);
    this.onChange = () => this.live?.follow();
    this.live.start();
  }

  lookAway(): void {
    this.live?.stop();
    this.live = null;
  }

  announce(context: string): void {
    this.live?.announce(this.active.id, context);
  }

  async restart(): Promise<void> {
    this.projects?.flush();
    this.projects = new Projects({
      documents: new Documents(this.folder),
      newId: (prefix = 'id') => `${prefix}-${process.pid}-${Date.now().toString(36)}-${++nextId}`,
      onChange: () => this.onChange(),
      connect: (serverUrl, token) => this.reception.client(serverUrl, token),
      // Syncing is asked for by name in these tests, so it never surprises.
      syncDelayMs: 3600_000,
    });
    await this.projects.open();
  }

  get active(): Project {
    return this.projects.active;
  }

  get link() {
    return this.projects.link(this.active.id);
  }

  edit(kind: EntityKind, row: { id: string } & Record<string, unknown>): void {
    this.projects.edit(this.active.id, kind, [row]);
  }

  erase(kind: EntityKind, id: string): void {
    this.projects.edit(this.active.id, kind, [], [id]);
  }

  sync(): Promise<void> {
    return this.projects.sync(this.active.id);
  }

  /** What a note says. */
  note(id: string): unknown {
    return this.active.entities.notes[id]?.body;
  }

  titles(kind: EntityKind): unknown[] {
    return Object.values(this.active.entities[kind]).map((row) => row.title ?? row.name).sort();
  }

  get people(): string[] {
    return this.active.members.map((member) => member.name).sort();
  }

  /** Everything on screen, in a form two phones can be compared by. */
  get contents(): unknown {
    return Object.entries(this.active.entities)
      .flatMap(([kind, rows]) => Object.values(rows).map((row) => `${kind} ${row.id} ${row.updatedAt} ${row.title ?? row.name ?? ''}`))
      .sort();
  }
}

export function phonesContract(server: { url: () => string }): void {
  const phones: Phone[] = [];
  const buy = async (): Promise<Phone> => {
    const phone = await Phone.bought();
    phones.push(phone);
    return phone;
  };

  afterEach(() => {
    // So that nothing is still waiting to be saved or sent.
    for (const phone of phones.splice(0)) {
      phone.lookAway();
      for (const p of phone.projects.all) phone.projects.forget(p.id);
    }
  });

  const share = (phone: Phone, userName = 'Ada') =>
    phone.projects.share(phone.active.id, { serverUrl: server.url(), userName });
  const join = (phone: Phone, inviteCode: string, userName = 'Deniz') =>
    phone.projects.join({ serverUrl: server.url(), inviteCode, userName });

  /** Ada has a project, and Deniz is in it. */
  async function together(): Promise<{ ada: Phone; deniz: Phone }> {
    const ada = await buy();
    ada.projects.start('Home');
    await share(ada);
    const deniz = await buy();
    await join(deniz, ada.active.share!.inviteCode);
    await ada.sync();
    return { ada, deniz };
  }

  async function settle(...all: Phone[]): Promise<void> {
    for (let i = 0; i < 2; i++) for (const phone of all) await phone.sync();
  }

  describe('sharing a project', () => {
    it('brings everything in it to the person who joins', async () => {
      const ada = await buy();
      ada.projects.start('Holiday');
      const me = ada.active.user.id;
      ada.edit('events', { id: 'flight', title: 'Flight', startsAt: 1, endsAt: 2, allDay: false });
      ada.edit('notes', { id: 'packing', title: 'Packing', body: 'Sun cream', linkedEventId: 'flight' });
      ada.edit('tasks', { id: 'visa', title: 'Visa', assigneeId: me, done: false });
      ada.edit('trips', { id: 'pot', name: 'Holiday pot', currency: 'EUR' });
      ada.edit('tripMembers', { id: 'ada-in-pot', tripId: 'pot', name: 'Me', userId: me });
      ada.edit('expenses', { id: 'taxi', tripId: 'pot', description: 'Taxi', amountCents: 3000, paidBy: 'ada-in-pot', spentAt: 1, splits: [{ memberId: 'ada-in-pot' }] });
      ada.edit('tasks', { id: 'oops', title: 'Deleted before sharing' });
      ada.erase('tasks', 'oops');

      await share(ada);
      await ada.sync();
      expect(pendingCount(ada.active)).toBe(0);

      const deniz = await buy();
      await join(deniz, ada.active.share!.inviteCode);
      expect(deniz.active.name).toBe('Holiday');
      expect(deniz.people).toEqual(['Ada', 'Deniz']);
      expect(deniz.titles('tasks')).toEqual(['Visa']);

      // Whatever was Ada's on her own phone is Ada's for Deniz too.
      const adaId = deniz.active.members.find((m) => m.name === 'Ada')!.id;
      expect(deniz.active.entities.tasks.visa).toMatchObject({ assigneeId: adaId, createdBy: adaId });
      expect(deniz.active.entities.tripMembers['ada-in-pot']).toMatchObject({ userId: adaId, name: 'Ada' });
      expect(deniz.active.entities.expenses.taxi).toMatchObject({ paidBy: 'ada-in-pot', splits: [{ memberId: 'ada-in-pot' }] });
      expect(deniz.active.entities.notes.packing).toMatchObject({ body: 'Sun cream', linkedEventId: 'flight' });

      await ada.sync();
      expect(ada.people).toEqual(['Ada', 'Deniz']);
      expect(deniz.contents).toEqual(ada.contents);
    });

    it('never sends what is in Personal, or in a project nobody was invited to', async () => {
      const { ada } = await together();
      const { personal } = ada.projects;
      ada.projects.edit(personal.id, 'notes', [{ id: 'diary', title: 'Diary', body: 'only mine' }]);
      ada.projects.start('Surprise party');
      ada.edit('notes', { id: 'plan', title: 'Balloons', body: 'only mine' });
      await ada.projects.syncAll();
      await ada.projects.sync(personal.id);
      expect(ada.reception.sent.join()).not.toContain('only mine');
      expect(ada.reception.sent.join()).not.toContain('Surprise party');
      await expect(ada.projects.share(personal.id, { serverUrl: server.url(), userName: 'Ada' })).rejects.toThrow();
    });

    it('makes one shared project however often the button is pressed', async () => {
      const ada = await buy();
      ada.projects.start('Home');
      await Promise.all([share(ada), share(ada), share(ada)]);
      await share(ada);
      expect(ada.reception.sent.filter((body) => body.includes('spaceName'))).toHaveLength(1);
    });

    it('stays as it was when there is no reception, and works the next time', async () => {
      const ada = await buy();
      ada.projects.start('Home');
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      ada.reception.offline = true;
      await expect(share(ada)).rejects.toThrow('No reception');
      expect(ada.active.share).toBeNull();
      expect(ada.titles('notes')).toEqual(['Boiler']);
      ada.reception.offline = false;
      await share(ada);
      expect(ada.active.share?.inviteCode).toMatch(/^\w{4}-\w{4}$/);
    });

    it('includes what was written while the server was answering', async () => {
      const ada = await buy();
      ada.projects.start('Home');
      const work = share(ada);
      ada.edit('notes', { id: 'late', title: 'Just in time' });
      await work;
      await ada.sync();
      const deniz = await buy();
      await join(deniz, ada.active.share!.inviteCode);
      expect(deniz.titles('notes')).toEqual(['Just in time']);
    });

    it('makes one project, and one person of everybody, if an answer gets lost', async () => {
      const ada = await buy();
      ada.projects.start('Home');
      ada.reception.losesAnswers = true;
      await expect(share(ada)).rejects.toThrow('No reception');
      ada.reception.losesAnswers = false;
      await share(ada);
      await ada.sync();
      expect(ada.link).toMatchObject({ shutOut: false, problem: null });
      expect(ada.people).toEqual(['Ada']);

      const deniz = await buy();
      const { inviteCode } = ada.active.share!;
      deniz.reception.losesAnswers = true;
      for (let i = 0; i < 2; i++) await expect(join(deniz, inviteCode)).rejects.toThrow('No reception');
      expect(deniz.projects.all).toHaveLength(1);
      // Tried again another day.
      await deniz.restart();
      deniz.reception.losesAnswers = false;
      await join(deniz, inviteCode);
      await ada.sync();
      expect(ada.people).toEqual(['Ada', 'Deniz']);
      expect(deniz.link.shutOut).toBe(false);
    });

    it('leaves nothing at the server of a project that was deleted meanwhile', async () => {
      const ada = await buy();
      ada.projects.start('Home');
      const sharing = share(ada);
      ada.projects.forget(ada.active.id);
      await sharing;
      expect(ada.projects.all.map((project) => project.name)).toEqual(['Personal']);
      const [token] = ada.reception.tokens;
      await expect(ada.reception.client(server.url(), token!).me()).rejects.toMatchObject({ status: 401 });
    });

    it('moves a project with thousands of records', { timeout: 30_000 }, async () => {
      const ada = await buy();
      ada.projects.start('Archive');
      const many = (kind: EntityKind, count: number) =>
        ada.projects.edit(ada.active.id, kind, Array.from({ length: count }, (_, i) => ({ id: `${kind}-${i}`, title: `${kind} ${i}`, body: 'x'.repeat(200) })));
      many('notes', 3500);
      many('tasks', 3500);
      await share(ada);
      await ada.sync();
      expect(pendingCount(ada.active)).toBe(0);
      const deniz = await buy();
      await join(deniz, ada.active.share!.inviteCode);
      expect(Object.keys(deniz.active.entities.notes)).toHaveLength(3500);
      expect(Object.keys(deniz.active.entities.tasks)).toHaveLength(3500);
      expect(deniz.contents).toEqual(ada.contents);
      expect(deniz.reception.pulls).toBeLessThan(20);
    });
  });

  describe('keeping in step', () => {
    it('carries edits and deletions both ways', async () => {
      const { ada, deniz } = await together();
      ada.edit('shoppingItems', { id: 'milk', name: 'Milk', checked: false });
      await settle(ada, deniz);
      deniz.edit('shoppingItems', { id: 'milk', checked: true });
      deniz.edit('shoppingItems', { id: 'eggs', name: 'Eggs' });
      await settle(deniz, ada);
      expect(ada.active.entities.shoppingItems.milk).toMatchObject({ name: 'Milk', checked: true });
      ada.erase('shoppingItems', 'milk');
      await settle(ada, deniz);
      expect(deniz.titles('shoppingItems')).toEqual(['Eggs']);
      expect(ada.titles('shoppingItems')).toEqual(['Eggs']);
    });

    it('sends what was written without reception once there is some', async () => {
      const { ada, deniz } = await together();
      ada.reception.offline = true;
      ada.edit('shoppingItems', { id: 'milk', name: 'Milk' });
      await ada.sync();
      expect(ada.link.online).toBe(false);
      expect(pendingCount(ada.active)).toBe(1);
      // Closed in the shop, opened again at home.
      await ada.restart();
      expect(pendingCount(ada.active)).toBe(1);
      ada.reception.offline = false;
      await settle(ada, deniz);
      expect(ada.link.online).toBe(true);
      expect(deniz.titles('shoppingItems')).toEqual(['Milk']);
    });

    it('keeps an edit made while the last one was being sent', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'First' });
      ada.reception.beforePushArrives = () => {
        ada.reception.beforePushArrives = () => undefined;
        ada.edit('notes', { id: 'n1', title: 'Second' });
      };
      await ada.sync();
      expect(ada.titles('notes')).toEqual(['Second']);
      await settle(ada, deniz);
      expect(deniz.titles('notes')).toEqual(['Second']);
    });

    it.each([
      ['earlier', -5000, 'Ada'],
      ['later', 5000, 'Deniz'],
    ])('agrees when an edit crosses one stamped %s by the other phone', async (_when, skew, winner) => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Start' });
      await settle(ada, deniz);

      // Deniz's clock is off, and their edit arrives while Ada is typing.
      const real = Date.now;
      Date.now = () => real() + 1000 + skew;
      deniz.edit('notes', { id: 'n1', title: 'Deniz' });
      Date.now = real;
      await deniz.sync();
      ada.reception.beforePullArrives = () => {
        ada.reception.beforePullArrives = () => undefined;
        Date.now = () => real() + 1000;
        ada.edit('notes', { id: 'n1', title: 'Ada' });
        Date.now = real;
      };
      await ada.sync();
      await settle(ada, deniz);
      expect(ada.titles('notes')).toEqual([winner]);
      expect(deniz.contents).toEqual(ada.contents);
    });

    it('keeps what both have written in a note', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent\n\nTo do' });
      await settle(ada, deniz);

      ada.edit('notes', { id: 'n1', body: 'Tent\nSun cream\n\nTo do' });
      deniz.edit('notes', { id: 'n1', title: 'Packing for Sardinia' });
      deniz.edit('notes', { id: 'n1', body: 'Tent\n\nTo do\nWater the plants', pinned: true });
      await settle(deniz, ada);
      for (const phone of [ada, deniz]) {
        expect(phone.active.entities.notes.n1).toMatchObject({
          title: 'Packing for Sardinia', body: 'Tent\nSun cream\n\nTo do\nWater the plants', pinned: true,
        });
        expect(pendingCount(phone.active)).toBe(0);
      }
    });

    it('keeps it however the changes cross, and says nothing twice', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: '' });
      await settle(ada, deniz);

      let line = 0;
      const write = (phone: Phone, who: string): void => {
        const body = String(phone.note('n1'));
        phone.edit('notes', { id: 'n1', body: `${body}${body && '\n'}${who} ${++line}` });
      };
      // Each goes on writing at the worst of moments: with a change of theirs on
      // its way there, or an answer on its way back.
      ada.reception.beforePushArrives = () => void (line < 30 && write(ada, 'Ada'));
      deniz.reception.beforePullArrives = async () => {
        if (line >= 30) return;
        write(deniz, 'Deniz');
        await ada.sync();
      };
      write(ada, 'Ada');
      write(deniz, 'Deniz');
      await settle(ada, deniz, ada, deniz);

      const lines = String(ada.note('n1')).split('\n');
      const numbers = lines.map((text) => Number(text.split(' ')[1])).sort((a, b) => a - b);
      expect(numbers).toEqual(Array.from({ length: line }, (_, i) => i + 1));
      expect(line).toBeGreaterThanOrEqual(30);
      expect(deniz.contents).toEqual(ada.contents);
      expect(deniz.note('n1')).toBe(ada.note('n1'));
    });

    it('keeps two lists apart that are written at the same time', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Friday at 8' });
      await settle(ada, deniz);

      // Line by line, each below their own last one, and always before hearing
      // of the other's.
      const last = new Map([ada, deniz].map((phone) => [phone, 'Friday at 8']));
      const write = (phone: Phone, line: string): void => {
        const body = String(phone.note('n1')).split('\n');
        const heading = Math.max(0, body.indexOf(phone === ada ? 'Ada:' : 'Deniz:'));
        body.splice(body.indexOf(last.get(phone)!, heading) + 1, 0, line);
        phone.edit('notes', { id: 'n1', body: body.join('\n') });
        last.set(phone, line);
      };
      for (const [adas, denizs] of [['Ada:', 'Deniz:'], ['Socks', 'Socks'], ['Charger', 'Razor']] as const) {
        write(ada, adas);
        write(deniz, denizs);
        await ada.sync();
        await deniz.sync();
      }
      await settle(ada, deniz);
      const lists = ['Ada:', 'Socks', 'Charger', 'Deniz:', 'Socks', 'Razor'];
      for (const phone of [ada, deniz]) expect(phone.note('n1')).toBe(['Friday at 8', ...lists].join('\n'));
    });

    it('knows its own writing again when no answer had come', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent' });
      await settle(ada, deniz);

      deniz.edit('notes', { id: 'n1', body: 'Tent\nSun cr' });
      deniz.reception.beforePushArrives = () => {
        throw new ApiError('No reception', 0);
      };
      await deniz.sync();
      expect(pendingCount(deniz.active)).toBe(1);
      deniz.edit('notes', { id: 'n1', body: 'Tent\nSun cream' });
      deniz.reception.beforePushArrives = () => undefined;
      await settle(deniz, ada);
      expect([deniz.note('n1'), ada.note('n1')]).toEqual(['Tent\nSun cream', 'Tent\nSun cream']);
    });

    it('takes a pin off again that had arrived without an answer', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent' });
      await settle(ada, deniz);

      deniz.edit('notes', { id: 'n1', title: 'Packing list', pinned: true });
      deniz.reception.beforePushArrives = () => {
        throw new ApiError('No reception', 0);
      };
      await deniz.sync();
      await ada.sync();
      ada.edit('notes', { id: 'n1', body: 'Tent\nStove' });
      await ada.sync();

      deniz.reception.beforePushArrives = () => undefined;
      deniz.edit('notes', { id: 'n1', title: 'Packing', pinned: false });
      await settle(deniz, ada);
      for (const phone of [ada, deniz]) {
        const { title, pinned, body } = phone.active.entities.notes.n1!;
        expect({ title, pinned, body }).toEqual({ title: 'Packing', pinned: false, body: 'Tent\nStove' });
      }
    });

    it('does not put back a pin that somebody else has taken off, after answers were lost', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent' });
      await settle(ada, deniz);

      let answers = 0;
      deniz.reception.beforePushArrives = () => {
        if (answers-- === 0) throw new ApiError('No reception', 0);
      };
      deniz.edit('notes', { id: 'n1', body: 'Tent\nSocks' });
      await deniz.sync();
      await ada.sync();
      ada.edit('notes', { id: 'n1', pinned: true });
      await ada.sync();

      // He hears of the pin, and what he sends next has it as well.
      answers = 1;
      deniz.edit('notes', { id: 'n1', body: 'Tent\nSocks\nHats' });
      await deniz.sync();
      expect(deniz.active.entities.notes.n1!.pinned).toBe(true);
      await ada.sync();
      ada.edit('notes', { id: 'n1', pinned: false });
      await ada.sync();

      deniz.reception.beforePushArrives = () => undefined;
      deniz.edit('notes', { id: 'n1', body: 'Tent\nSocks\nHats\nKeys' });
      await settle(deniz, ada);
      for (const phone of [ada, deniz]) {
        expect(phone.active.entities.notes.n1).toMatchObject({ pinned: false, body: 'Tent\nSocks\nHats\nKeys' });
      }
    });

    it('remembers over a restart what a note was before it was changed', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent\nHats' });
      await settle(ada, deniz);
      deniz.reception.offline = true;
      deniz.edit('notes', { id: 'n1', body: 'Tent\nHats\nKeys' });
      await deniz.sync();
      ada.edit('notes', { id: 'n1', body: 'Tent' });
      await ada.sync();

      await deniz.restart();
      deniz.reception.offline = false;
      await settle(deniz, ada);
      expect([deniz.note('n1'), ada.note('n1')]).toEqual(['Tent\nKeys', 'Tent\nKeys']);
    });

    it.each([
      ['earlier', false],
      ['earlier', true],
      ['later', false],
      ['later', true],
    ])('keeps what both added to a new note that arrived unheard, hers written %s (restart: %s)', async (when, restart) => {
      const { ada, deniz } = await together();
      const real = Date.now;
      const write = (phone: Phone, body: string, seconds: number): void => {
        Date.now = () => real() + seconds * 1000;
        phone.edit('notes', { id: 'n1', title: 'Packing', body });
        Date.now = real;
      };
      write(ada, 'Tent', 0);
      ada.reception.beforePushArrives = () => {
        throw new ApiError('No reception', 0);
      };
      await ada.sync();
      ada.reception.beforePushArrives = () => undefined;
      if (restart) await ada.restart();

      await deniz.sync();
      write(deniz, 'Tent\nPassports', 2);
      await deniz.sync();
      write(ada, 'Tent\nSun cream', when === 'later' ? 3 : 1);
      await settle(ada, deniz);
      // Until the app is started again, it knows that "Tent" was hers to go on from.
      const both = restart ? 'Tent\nPassports\nSun cream' : 'Tent\nSun cream\nPassports';
      for (const phone of [ada, deniz]) {
        expect(phone.note('n1')).toBe(both);
        expect(pendingCount(phone.active)).toBe(0);
      }
    });

    it('leaves alone what others made of a new note that arrived unheard', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent\nHats' });
      ada.reception.beforePushArrives = () => {
        throw new ApiError('No reception', 0);
      };
      await ada.sync();
      ada.reception.beforePushArrives = () => undefined;

      await deniz.sync();
      deniz.edit('notes', { id: 'n1', title: 'Packing for Sardinia', body: 'Tent' });
      await deniz.sync();
      await settle(ada, deniz);
      for (const phone of [ada, deniz]) {
        expect(phone.active.entities.notes.n1).toMatchObject({ title: 'Packing for Sardinia', body: 'Tent' });
        expect(pendingCount(phone.active)).toBe(0);
      }
    });

    it('deletes no words that whoever deletes it has not seen', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: '', body: '' });
      await settle(ada, deniz);
      deniz.edit('notes', { id: 'n1', title: 'Packing', body: 'Passports' });
      await deniz.sync();

      // She puts it away again as an empty note, which deletes it.
      ada.erase('notes', 'n1');
      await settle(ada, deniz);
      for (const phone of [ada, deniz]) {
        expect(phone.active.entities.notes.n1).toMatchObject({ title: 'Packing', body: 'Passports' });
        expect(pendingCount(phone.active)).toBe(0);
      }

      // Now she has seen them.
      ada.erase('notes', 'n1');
      await settle(ada, deniz);
      expect([ada.note('n1'), deniz.note('n1')]).toEqual([undefined, undefined]);
    });

    it.each([
      ['not sent yet', (phone: Phone) => phone.edit('notes', { id: 'n1', body: 'Tent\nPassports' })],
      [
        'only just typed',
        (phone: Phone) =>
          void phone.projects.openNotes.add({
            id: 'n1',
            save: () => phone.edit('notes', { id: 'n1', body: 'Tent\nPassports' }),
          }),
      ],
    ])('keeps a note that is deleted while there are words in it that are %s', async (_, write) => {
      const { ada, deniz } = await together();
      const ece = await buy();
      await join(ece, ada.active.share!.inviteCode, 'Ece');
      ada.edit('notes', { id: 'n1', title: 'Packing', body: 'Tent' });
      await settle(ada, deniz, ece);

      write(deniz);
      ece.edit('notes', { id: 'n1', body: 'Tent\nHats' });
      ada.erase('notes', 'n1');
      await settle(ada, deniz, ece, ada, deniz);
      for (const phone of [ada, deniz, ece]) {
        expect(phone.active.entities.notes.n1).toMatchObject({ title: 'Packing', deleted: false });
        expect(String(phone.note('n1')).split('\n').sort()).toEqual(['Hats', 'Passports', 'Tent']);
        expect(pendingCount(phone.active)).toBe(0);
      }
    });

    it('lets the later of the two count where there are no new words', async () => {
      const { ada, deniz } = await together();
      const real = Date.now;
      const after = (seconds: number, act: () => void): void => {
        Date.now = () => real() + seconds * 1000;
        act();
        Date.now = real;
      };
      for (const id of ['pinned first', 'deleted first', 'deleted by both', 'arrived unheard']) {
        ada.edit('notes', { id: id.replaceAll(' ', '-'), title: id, body: 'Tent' });
      }
      await settle(ada, deniz);

      ada.edit('notes', { id: 'arrived-unheard', body: 'Tent\nHats' });
      ada.reception.beforePushArrives = () => {
        throw new ApiError('No reception', 0);
      };
      await ada.sync();
      ada.reception.beforePushArrives = () => undefined;

      after(1, () => deniz.edit('notes', { id: 'pinned-first', pinned: true }));
      after(3, () => deniz.edit('notes', { id: 'deleted-first', pinned: true }));
      after(2, () => {
        for (const id of ['pinned-first', 'deleted-first', 'deleted-by-both', 'arrived-unheard']) ada.erase('notes', id);
      });
      after(3, () => deniz.erase('notes', 'deleted-by-both'));
      await settle(deniz, ada, deniz);
      for (const phone of [ada, deniz]) {
        expect(phone.titles('notes')).toEqual(['deleted first']);
        expect(pendingCount(phone.active)).toBe(0);
      }
    });

    it('clears away a ledger with all that is in it', async () => {
      const { ada, deniz } = await together();
      const expense = (id: string) => ({
        id, tripId: 'trip', description: id, amountCents: 900, currency: 'EUR', paidBy: 'm1', spentAt: 1, splits: [],
      });
      ada.edit('trips', { id: 'trip', name: 'Sardinia', currency: 'EUR' });
      ada.edit('tripMembers', { id: 'm1', tripId: 'trip', name: 'Ada' });
      await settle(ada, deniz);

      ada.erase('trips', 'trip');
      deniz.edit('expenses', expense('Ferry'));
      await ada.sync();
      await settle(deniz, ada);
      for (const phone of [ada, deniz]) {
        const { trips, tripMembers, expenses } = phone.active.entities;
        expect([trips, tripMembers, expenses]).toEqual([{}, {}, {}]);
        expect(pendingCount(phone.active)).toBe(0);
      }
      expect(deniz.active.share!.refused).toBe(
        'The others will not see “Ferry”. The reason given was: somebody has deleted the ledger it was for.',
      );
      expect(ada.active.share!.refused ?? null).toBeNull();
    });

    it('lets a deliberate edit win over one from a phone whose clock is ahead', async () => {
      const { ada, deniz } = await together();
      const real = Date.now;
      Date.now = () => real() + 24 * 3600_000;
      deniz.edit('notes', { id: 'n1', title: 'From tomorrow' });
      Date.now = real;
      await settle(deniz, ada);
      ada.edit('notes', { id: 'n1', title: 'Corrected today' });
      await settle(ada, deniz);
      expect(ada.titles('notes')).toEqual(['Corrected today']);
      expect(deniz.titles('notes')).toEqual(['Corrected today']);
    });

    it('reports a change nobody else can have, and gets on with the rest', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'an id with spaces', title: 'Boiler' });
      ada.edit('notes', { id: 'fine', title: 'Fine' });
      await ada.sync();
      expect(ada.active.share!.refused).toContain('The others will not see “Boiler”.');
      expect(pendingCount(ada.active)).toBe(0);
      expect(ada.titles('notes')).toEqual(['Boiler', 'Fine']);
      await deniz.sync();
      expect(deniz.titles('notes')).toEqual(['Fine']);

      // It is said until somebody has read it, even if the app is closed first.
      ada.edit('notes', { id: 'another one', title: 'Radiators' });
      await ada.sync();
      await ada.restart();
      await ada.sync();
      expect(ada.active.share!.refused).toMatch(/“Boiler”.*“Radiators”/s);
      ada.projects.noted(ada.active.id);
      await ada.sync();
      expect(ada.active.share!.refused).toBeNull();
    });

    it('says which change it was, as well as it can', async () => {
      const { ada } = await together();
      const said = async (): Promise<string> => {
        await ada.sync();
        const text = ada.active.share!.refused!;
        ada.projects.noted(ada.active.id);
        return text.slice(0, text.indexOf(' The reason'));
      };
      ada.edit('links', { id: 'l1', url: `https://example.com/${'x'.repeat(5000)}` });
      expect(await said()).toBe(`The others will not see “https://example.com/${'x'.repeat(40)}”.`);
      ada.edit('settlements', { id: 'no name', amountCents: 100 });
      expect(await said()).toBe('The others will not see one of your changes.');
      ada.edit('settlements', { id: 'no name', amountCents: 100 });
      ada.edit('settlements', { id: 'nor here', amountCents: 200 });
      expect(await said()).toBe('The others will not see 2 of your changes.');
      ada.edit('notes', { id: 'has one', title: 'Boiler' });
      ada.edit('notes', { id: 'has one too', title: 'Radiators' });
      expect(await said()).toBe('The others will not see “Boiler” and 1 more.');
    });

    it('has the same text on both phones, however long it is', async () => {
      const { ada, deniz } = await together();
      // An emoji is two characters, and must not be cut in half.
      ada.edit('notes', { id: 'n1', title: `${'x'.repeat(499)}😀 and more`, body: 'y'.repeat(200_000) });
      ada.edit('links', { id: 'l1', url: 'https://example.com', title: 'z'.repeat(600), siteName: 's'.repeat(300) });
      await settle(ada, deniz);
      expect(ada.active.share!.refused).toBeUndefined();
      expect(deniz.titles('notes')).toEqual(['x'.repeat(499)]);
      expect(String(deniz.active.entities.notes.n1!.body)).toHaveLength(100_000);
      expect(deniz.contents).toEqual(ada.contents);
    });

    it('passes on new names for the project and the people in it', async () => {
      const { ada, deniz } = await together();
      await ada.projects.rename(ada.active.id, 'Our home');
      await ada.projects.renameSelf(ada.active.id, 'Ada L.');
      await deniz.sync();
      expect(deniz.active.name).toBe('Our home');
      expect(deniz.people).toEqual(['Ada L.', 'Deniz']);
    });

    it('still works with a server from before pulls carried the project along', async () => {
      const { ada, deniz } = await together();
      deniz.reception.oldServer = true;
      await ada.projects.rename(ada.active.id, 'Our home');
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      await ada.sync();
      await deniz.sync();
      expect(deniz.active.name).toBe('Our home');
      expect(deniz.people).toEqual(['Ada', 'Deniz']);
      expect(deniz.titles('notes')).toEqual(['Boiler']);
      expect(deniz.link.problem).toBeNull();
    });

    it('fetches once for a burst of news, and not at all for old news', async () => {
      const { ada, deniz } = await together();
      let pulls = 0;
      ada.reception.beforePullArrives = () => void pulls++;
      deniz.edit('notes', { id: 'n1', title: 'Boiler' });
      await deniz.sync();
      const { rev } = deniz.active.share!;
      const { id } = ada.active;
      await Promise.all([rev - 1, rev, rev].map((at) => ada.projects.catchUp(id, at)));
      expect(ada.titles('notes')).toEqual(['Boiler']);
      await ada.projects.catchUp(id, rev);
      expect(pulls).toBe(1);

      // News that arrives while a round is already fetching it.
      deniz.edit('notes', { id: 'n1', title: 'New boiler' });
      await deniz.sync();
      const round = ada.sync();
      await Promise.all([round, ada.projects.catchUp(id, deniz.active.share!.rev)]);
      expect(ada.titles('notes')).toEqual(['New boiler']);
      expect(pulls).toBe(2);
    });

    it('syncs again for whoever asks while it is under way, and only once for all of them', async () => {
      const { ada } = await together();
      let pulls = 0;
      ada.reception.beforePullArrives = () => void pulls++;
      const first = ada.sync();
      const others = [ada.sync(), ada.sync(), ada.sync()];
      await Promise.all([first, ...others]);
      expect(pulls).toBe(2);
    });

    it('never has two rounds going at once, even if a screen asks in the middle of one', async () => {
      const { ada } = await together();
      let going = 0;
      let most = 0;
      let asked = 0;
      ada.reception.beforePullArrives = async () => {
        most = Math.max(most, ++going);
        await new Promise((resolve) => setTimeout(resolve, 5));
        going--;
      };
      ada.onChange = () => {
        if (asked++ < 20) void ada.sync();
      };
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      for (let i = 0; i < 5; i++) await ada.sync();
      ada.onChange = () => undefined;
      await ada.sync();
      expect(asked).toBeGreaterThan(1);
      expect(most).toBe(1);
      expect(pendingCount(ada.active)).toBe(0);
    });
  });

  describe('sharing costs', () => {
    const rows = <T,>(phone: Phone, kind: EntityKind) => Object.values(phone.active.entities[kind]) as unknown as T[];
    const onIt = (phone: Phone) => rows<TripMember>(phone, 'tripMembers');
    const payments = (phone: Phone) => rows<Settlement>(phone, 'settlements');
    const debts = (phone: Phone) =>
      summarizeTrip(onIt(phone), rows<Expense>(phone, 'expenses'), payments(phone), 'EUR').transfers.map((debt) => ({
        ...debt,
        from: onIt(phone).find((entry) => entry.id === debt.fromMemberId)?.userId,
      }));
    const pay = (phone: Phone) => payDebt(phone.projects, 'pot', debts(phone)[0]!);
    const add = (phone: Phone, name: string) => {
      const { members } = phone.active;
      phone.edit('tripMembers', participantFor('pot', members.find((m) => m.name === name)!, onIt(phone), members));
    };

    /** Ada has paid the rent, so Deniz owes her half of it. */
    async function withDebt(): Promise<{ ada: Phone; deniz: Phone }> {
      const { ada, deniz } = await together();
      ada.edit('trips', { id: 'pot', name: 'Everyday', currency: 'EUR' });
      add(ada, 'Ada');
      add(ada, 'Deniz');
      const [paidBy, other] = onIt(ada).map((entry) => entry.id);
      ada.edit('expenses', {
        id: 'rent', tripId: 'pot', description: 'Rent', amountCents: 10_000, currency: 'EUR', rateToTrip: 1, paidBy,
        spentAt: 1, splitMode: 'equal', splits: [{ memberId: paidBy }, { memberId: other }],
      });
      await settle(ada, deniz);
      expect(debts(deniz)).toMatchObject([{ from: deniz.active.user.id, amountCents: 5000 }]);
      return { ada, deniz };
    }

    it('counts a payment once that both of them note down', async () => {
      const { ada, deniz } = await withDebt();
      expect(pay(ada)).toBe(true);
      expect(pay(deniz)).toBe(true);
      await settle(ada, deniz);
      for (const phone of [ada, deniz]) {
        expect(payments(phone)).toHaveLength(1);
        expect(debts(phone)).toEqual([]);
      }
      expect(ada.contents).toEqual(deniz.contents);
    });

    it('can pay again after a payment was deleted, on a phone whose clock is behind', async () => {
      const { ada, deniz } = await withDebt();
      for (let i = 0; i < 2; i++) {
        pay(i ? deniz : ada);
        await settle(ada, deniz);
        deletePayment(ada.projects, payments(ada)[0]!);
        await settle(ada, deniz);
        expect(debts(deniz)).toHaveLength(1);
      }
      const real = Date.now;
      Date.now = () => real() - 60_000;
      expect(pay(deniz)).toBe(true);
      Date.now = real;
      await settle(deniz, ada);
      for (const phone of [ada, deniz]) {
        expect(payments(phone)).toHaveLength(1);
        expect(debts(phone)).toEqual([]);
      }
    });

    it('puts somebody on a ledger once, however many add them', async () => {
      const { ada, deniz } = await withDebt();
      await join(await buy(), ada.active.share!.inviteCode, 'Eva');
      await settle(ada, deniz);
      for (const phone of [ada, deniz]) {
        add(phone, 'Eva');
        phone.edit('tripMembers', guestFor('pot', 'Tom', onIt(phone), ''));
      }
      await settle(ada, deniz);
      for (const phone of [ada, deniz]) expect(phone.titles('tripMembers')).toEqual(['Ada', 'Deniz', 'Eva', 'Tom']);
    });

    it('knows somebody who comes back on a new phone, with what they owe', async () => {
      const { ada, deniz } = await withDebt();
      await deniz.projects.renameSelf(deniz.active.id, 'Deniz K');
      renameOnLedgers(deniz.projects, deniz.active.id);
      await settle(deniz, ada);
      await ada.projects.removeMember(ada.active.id, deniz.active.user.id);
      expect(ada.titles('tripMembers')).toEqual(['Ada', 'Deniz K']);

      const next = await buy();
      await join(next, ada.active.share!.inviteCode, 'deniz k');
      await settle(ada, next);
      add(next, 'deniz k');
      add(ada, 'deniz k');
      await settle(ada, next);
      for (const phone of [ada, next]) {
        expect(phone.titles('tripMembers')).toEqual(['Ada', 'deniz k']);
        expect(debts(phone)).toMatchObject([{ from: next.active.user.id, amountCents: 5000 }]);
      }
    });
  });

  describe('while the app is on screen', () => {
    it('hears of what the others change, without asking', async () => {
      const { ada, deniz } = await together();
      deniz.watch();
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      await ada.sync();
      await vi.waitFor(() => expect(deniz.titles('notes')).toEqual(['Boiler']));
      await ada.projects.rename(ada.active.id, 'Our home');
      await vi.waitFor(() => expect(deniz.active.name).toBe('Our home'));
    });

    it('hears of what its owner changes on another phone', async () => {
      const { ada } = await together();
      const old = await ada.copy();
      phones.push(old);
      old.watch();
      await old.sync();
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      await ada.sync();
      await vi.waitFor(() => expect(old.titles('notes')).toEqual(['Boiler']));
      await ada.projects.rename(ada.active.id, 'Our home');
      await vi.waitFor(() => expect(old.active.name).toBe('Our home'));
    });

    it('asks nothing about its own changes', async () => {
      const { ada } = await together();
      let pulls = 0;
      ada.watch();
      await ada.sync();
      ada.reception.beforePullArrives = () => void pulls++;
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      await ada.sync();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(pulls).toBe(1);
    });

    it('shows who is shopping, for as long as they are', async () => {
      const { ada, deniz } = await together();
      ada.watch();
      deniz.watch();
      const who = () => ada.link.presence.map((entry) => `${entry.name} ${entry.context}`);
      await vi.waitFor(() => {
        deniz.announce('shopping');
        expect(who()).toEqual(['Deniz shopping']);
      });
      deniz.announce('');
      await vi.waitFor(() => expect(who()).toEqual([]));
      deniz.announce('shopping');
      await vi.waitFor(() => expect(who()).toEqual(['Deniz shopping']));
      deniz.lookAway();
      await vi.waitFor(() => expect(who()).toEqual([]));
    });

    it('hears of having been taken out', async () => {
      const { ada, deniz } = await together();
      deniz.watch();
      await deniz.sync();
      await ada.projects.removeMember(ada.active.id, deniz.active.user.id);
      await vi.waitFor(() => expect(deniz.link.shutOut).toBe(true));
    });
  });

  describe('coming and going', () => {
    it('does not put anyone in a project twice', async () => {
      const { ada, deniz } = await together();
      await join(deniz, ada.active.share!.inviteCode);
      expect(deniz.projects.all).toHaveLength(2);
      // Not even with a new code the phone has not heard of yet.
      await ada.projects.rotateInvite(ada.active.id);
      deniz.projects.activate(deniz.projects.personal.id);
      await join(deniz, ada.active.share!.inviteCode);
      expect(deniz.active.name).toBe('Home');
      expect(deniz.projects.all).toHaveLength(2);
      await settle(ada, deniz);
      expect(ada.people).toEqual(['Ada', 'Deniz']);
    });

    it('joins once, however often the button is pressed', async () => {
      const { ada } = await together();
      const third = await buy();
      const code = ada.active.share!.inviteCode;
      const joined = await Promise.all([join(third, code, 'Ece'), join(third, code, 'Ece')]);
      expect(joined[0]!.id).toBe(joined[1]!.id);
      expect(third.projects.all).toHaveLength(2);
      await third.sync();
      expect(third.link.shutOut).toBe(false);
      await ada.sync();
      expect(ada.people).toEqual(['Ada', 'Deniz', 'Ece']);
    });

    it('lets somebody back in who has not heard yet that they were taken out', async () => {
      const { ada, deniz } = await together();
      await ada.projects.removeMember(ada.active.id, deniz.active.user.id);
      await join(deniz, ada.active.share!.inviteCode);
      expect(deniz.projects.all).toHaveLength(2);
      await settle(deniz, ada);
      expect(deniz.link).toMatchObject({ shutOut: false, online: true });
      expect(ada.people).toEqual(['Ada', 'Deniz']);
    });

    it('gives a project the name it has by the time it is shared', async () => {
      const ada = await buy();
      ada.projects.start('Hmoe');
      ada.reception.losesAnswers = true;
      await expect(share(ada)).rejects.toMatchObject({ status: 0 });
      ada.reception.losesAnswers = false;
      await ada.projects.rename(ada.active.id, 'Home');
      await share(ada);
      await ada.sync();
      expect(ada.active.name).toBe('Home');
      const deniz = await buy();
      expect((await join(deniz, ada.active.share!.inviteCode)).name).toBe('Home');
    });

    it('does not let an old invite in', async () => {
      const { ada } = await together();
      const old = ada.active.share!.inviteCode;
      await ada.projects.rotateInvite(ada.active.id);
      const stranger = await buy();
      await expect(join(stranger, old, 'Stranger')).rejects.toMatchObject({ status: 404 });
      expect(stranger.projects.all).toHaveLength(1);
    });

    it('leaves what someone added, or takes it along, as they wish', async () => {
      const { ada, deniz } = await together();
      const third = await buy();
      await join(third, ada.active.share!.inviteCode, 'Ece');
      deniz.edit('notes', { id: 'from-deniz', title: 'From Deniz' });
      third.edit('notes', { id: 'from-ece', title: 'From Ece' });

      // Neither had synced yet. What stays still has to arrive.
      await deniz.projects.leave(deniz.active.id, false);
      await third.sync();
      await third.projects.leave(third.active.id, true);
      expect(deniz.projects.all.map((p) => p.name)).toEqual(['Personal']);
      expect(third.active.personal).toBe(true);

      await ada.sync();
      expect(ada.people).toEqual(['Ada']);
      expect(ada.titles('notes')).toEqual(['From Deniz']);
    });

    it('stays in the project if leaving did not work', async () => {
      const { ada, deniz } = await together();
      deniz.reception.offline = true;
      await expect(deniz.projects.leave(deniz.active.id, false)).rejects.toThrow('No reception');
      expect(deniz.active.name).toBe('Home');

      // Nor does anybody leave without what they meant to leave behind.
      deniz.reception.offline = false;
      deniz.edit('notes', { id: 'n1', title: 'Where the key is' });
      deniz.reception.beforePushArrives = () => {
        throw new ApiError('Busy', 503);
      };
      await expect(deniz.projects.leave(deniz.active.id, false)).rejects.toMatchObject({ status: 0 });
      expect(deniz.people).toEqual(['Ada', 'Deniz']);
      deniz.reception.beforePushArrives = () => undefined;
      await deniz.projects.leave(deniz.active.id, false);
      await ada.sync();
      expect(ada.titles('notes')).toEqual(['Where the key is']);
    });

    it('notices having been taken out, and can keep a copy', async () => {
      const { ada, deniz } = await together();
      ada.edit('events', { id: 'party', title: 'Party', startsAt: 1, endsAt: 2 });
      ada.edit('notes', { id: 'n1', title: 'Guests', linkedEventId: 'party' });
      await settle(ada, deniz);
      await ada.projects.removeMember(ada.active.id, deniz.active.user.id);
      expect(ada.people).toEqual(['Ada']);

      await deniz.sync();
      expect(deniz.link.shutOut).toBe(true);
      expect(deniz.titles('notes')).toEqual(['Guests']);

      const settings = { ...deniz.active.phone.settings, availabilityCalendarIds: ['work'], shareBusyTitles: true };
      deniz.projects.setOnThisPhone(deniz.active.id, { settings });
      deniz.projects.keepAsOwn(deniz.active.id);
      expect(deniz.active).toMatchObject({ name: 'Home', share: null });
      // Whoever they share it with next has not been told when they are busy.
      expect(deniz.active.phone.settings).toMatchObject({ availabilityCalendarIds: [], shareBusyTitles: false });
      expect(deniz.link.shutOut).toBe(false);
      const [note] = Object.values(deniz.active.entities.notes);
      expect(deniz.active.entities.events[String(note!.linkedEventId)]).toMatchObject({ title: 'Party' });

      // The copy is a project like any other: it can be shared itself, without
      // getting in the way of the one it came from.
      await share(deniz, 'Deniz');
      await deniz.sync();
      expect(deniz.link.problem).toBeNull();
      const guest = await buy();
      await join(guest, deniz.active.share!.inviteCode, 'Guest');
      expect(guest.titles('notes')).toEqual(['Guests']);
      await ada.sync();
      expect(ada.titles('notes')).toEqual(['Guests']);
      expect(ada.people).toEqual(['Ada']);
    });

    it('passes on nobody’s busy times to people they were not meant for', async () => {
      const { ada, deniz } = await together();
      const therapy = (id: string, who: Phone) => ({
        id, ownerId: who.active.user.id, startsAt: 1, endsAt: 2, allDay: false, label: 'Therapy',
      });
      ada.edit('busyBlocks', therapy('of-ada', ada));
      deniz.edit('busyBlocks', therapy('of-deniz', deniz));
      ada.edit('notes', { id: 'n1', title: 'Boiler' });
      await settle(ada, deniz);
      expect(Object.keys(deniz.active.entities.busyBlocks).sort()).toEqual(['of-ada', 'of-deniz']);

      await ada.projects.removeMember(ada.active.id, deniz.active.user.id);
      await deniz.sync();
      const kept = await deniz.copy();
      phones.push(kept);
      await kept.sync();
      kept.projects.keepAsOwn(kept.active.id);
      await share(kept, 'Deniz');
      const guest = await buy();
      await kept.sync();
      await join(guest, kept.active.share!.inviteCode, 'Guest');
      expect(guest.titles('notes')).toEqual(['Boiler']);
      expect(guest.active.entities.busyBlocks).toEqual({});

      // Back in with what they had never sent, which was theirs as somebody else.
      deniz.edit('busyBlocks', therapy('unsent', deniz));
      await join(deniz, ada.active.share!.inviteCode);
      await settle(deniz, ada);
      expect(Object.keys(ada.active.entities.busyBlocks)).toEqual(['of-ada']);
    });

    it('can come back after having been taken out', async () => {
      const { ada, deniz } = await together();
      ada.edit('notes', { id: 'n1', title: 'Old' });
      ada.edit('notes', { id: 'n3', title: 'Shared' });
      ada.edit('events', { id: 'party', title: 'Party', startsAt: 1, endsAt: 2 });
      await settle(ada, deniz);
      deniz.edit('notes', { id: 'n3', title: 'Shared, and changed' });
      deniz.edit('notes', { id: 'n2', title: 'Never sent', linkedEventId: 'party' });
      deniz.edit('tasks', { id: 't1', title: 'Mine to do', assigneeId: deniz.active.user.id });
      await ada.projects.removeMember(ada.active.id, deniz.active.user.id);
      ada.erase('notes', 'n1');
      await ada.sync();
      await deniz.sync();

      await join(deniz, ada.active.share!.inviteCode);
      expect(deniz.projects.all.map((p) => p.name)).toEqual(['Personal', 'Home']);
      expect(deniz.link.shutOut).toBe(false);
      await settle(deniz, ada);
      expect(deniz.titles('notes')).toEqual(['Never sent', 'Shared, and changed']);
      expect(ada.titles('notes')).toEqual(['Never sent', 'Shared, and changed']);
      // Changing something does not make it theirs.
      for (const phone of [ada, deniz]) expect(phone.active.entities.notes.n3!.createdBy).toBe(ada.active.user.id);
      expect(ada.people).toEqual(['Ada', 'Deniz']);
      expect(ada.active.entities.notes.n2!.linkedEventId).toBe('party');
      expect(ada.active.entities.tasks.t1!.assigneeId).toBe(deniz.active.user.id);
      expect(ada.contents).toEqual(deniz.contents);
    });

    it('has several projects going at once, and keeps them apart', async () => {
      const { ada, deniz } = await together();
      ada.projects.start('Work');
      await share(ada);
      ada.edit('notes', { id: 'w1', title: 'Work note' });
      const home = ada.projects.all.find((p) => p.name === 'Home')!;
      ada.projects.edit(home.id, 'notes', [{ id: 'h1', title: 'Home note' }]);
      await ada.projects.syncAll();
      await deniz.sync();
      expect(deniz.titles('notes')).toEqual(['Home note']);
      expect(ada.projects.all.map((p) => p.name)).toEqual(['Personal', 'Home', 'Work']);
    });
  });
}
