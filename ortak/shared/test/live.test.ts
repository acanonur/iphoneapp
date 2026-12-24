import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type ProjectClient } from '../src/client.js';
import { Documents } from '../src/documents.js';
import { LiveProjects } from '../src/live.js';
import { Projects, pendingCount } from '../src/projects.js';
import { Folder } from './folder.js';

/**
 * One phone, a pretend server, and a clock that can be turned. That nudges get
 * from phone to phone is tested against the real servers (phonesContract.ts).
 */

/** What stands between the phone and the server. */
const air = { requests: true, sockets: true, shutOut: false, trouble: 0, full: false };
let sockets: FakeSocket[] = [];
let pushed: string[] = [];
let rev = 0;

class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  readonly heard: { type: string; context?: string }[] = [];

  constructor(readonly url: string) {
    sockets.push(this);
    setTimeout(() => {
      if (!air.sockets) return this.drop();
      this.readyState = 1;
      this.onopen?.();
      this.tell({ type: 'hello', rev });
    }, 50);
  }
  send(text: string): void {
    if (!air.sockets) return; // Looks fine from here, and goes nowhere.
    const message = JSON.parse(text) as { type: string };
    this.heard.push(message);
    if (message.type === 'ping') setTimeout(() => this.tell({ type: 'pong' }), 50);
  }
  tell(message: object): void {
    if (air.sockets) this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(): void {
    this.readyState = 3;
    this.onclose?.();
  }
  close(): void {
    this.readyState = 3;
  }
}

async function throughTheAir<T>(answer: () => T): Promise<T> {
  await Promise.resolve();
  if (!air.requests) throw new ApiError('No reception', 0);
  if (air.shutOut) throw new ApiError('Not in it any more', 401);
  if (air.trouble) throw new ApiError('Request failed', air.trouble);
  return answer();
}

const space = { id: 'space', name: 'Home', baseCurrency: 'EUR', inviteCode: 'ABCD-2345' };
const member = { id: 'ada', name: 'Ada', color: '#111111' };
const friend = { id: 'deniz', name: 'Deniz', color: '#222222' };
const server = {
  serverUrl: 'https://mandalina.test',
  socketUrl: () => 'wss://mandalina.test/api/ws?token=t',
  joinSpace: () => throughTheAir(() => ({ token: 't', space, user: member, features: [] })),
  push: (changes: Record<string, { id: string }[]>) =>
    throughTheAir(() => {
      if (air.full) throw new ApiError('Enough for one day', 429);
      pushed.push(...Object.values(changes).flatMap((rows) => rows.map((row) => row.id)));
      rev++;
      return { rev, applied: {}, stale: {}, conflicts: {}, errors: [], serverTime: Date.now() };
    }),
  pull: () =>
    throughTheAir(() => ({ rev, changes: {}, serverTime: Date.now(), space, members: [member, friend], features: [] })),
  me: () => throughTheAir(() => ({ space, user: member, members: [member, friend], rev, presence: [] })),
} as unknown as ProjectClient;

let projects: Projects;
let live: LiveProjects;
let id: string;
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const link = () => projects.link(id);
const write = (note: string) => projects.edit(id, 'notes', [{ id: note, title: note, body: '' }]);

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-05-01T10:00:00Z') });
  vi.stubGlobal('WebSocket', FakeSocket);
  Object.assign(air, { requests: true, sockets: true, shutOut: false, trouble: 0, full: false });
  sockets = [];
  pushed = [];
  rev = 1;
  projects = new Projects({
    documents: new Documents(new Folder()),
    newId: (prefix = 'id') => `${prefix}-1`,
    connect: () => server,
    onChange: () => live?.follow(),
  });
  await projects.open();
  live = new LiveProjects(projects);
  const joined = projects.join({ inviteCode: 'ABCD-2345', serverUrl: 'https://mandalina.test', userName: 'Ada' });
  await after(0);
  await joined;
  id = projects.active.id;
});
afterEach(() => {
  live.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a live connection', () => {
  it('is only there while the app is on screen, and only for shared projects', async () => {
    expect(sockets).toHaveLength(0);
    live.start();
    await after(100);
    expect(sockets.map((socket) => socket.url)).toEqual(['wss://mandalina.test/api/ws?token=t']);
    live.stop();
    expect(sockets[0]!.readyState).toBe(3);
    await after(120_000);
    expect(sockets).toHaveLength(1);
  });

  it('shows who else is there, until the connection is lost', async () => {
    live.start();
    await after(100);
    const entries = [{ userId: 'deniz', name: 'Deniz', context: 'shopping', at: Date.now() }];
    sockets[0]!.tell({ type: 'presence', entries });
    expect(link().presence).toEqual(entries);
    live.announce(id, 'shopping');
    expect(sockets[0]!.heard).toEqual([{ type: 'presence', context: 'shopping' }]);
    sockets[0]!.drop();
    expect(link().presence).toEqual([]);
  });

  it('comes back after it is lost, a little less often each time', async () => {
    live.start();
    await after(100);
    air.sockets = false;
    sockets[0]!.drop();
    await after(60_000);
    // After 1, 2, 4, 8 and 16 seconds; the next one takes 30.
    expect(sockets).toHaveLength(6);
    air.sockets = true;
    await after(35_000);
    expect(sockets).toHaveLength(7);
    await after(120_000);
    expect(sockets).toHaveLength(7);
  });

  it('notices when a connection that looks open carries nothing', async () => {
    live.start();
    await after(100);
    air.sockets = false;
    await after(25_000 + 9_000);
    expect(sockets).toHaveLength(1);
    air.sockets = true;
    await after(1_000 + 1_100);
    expect(sockets).toHaveLength(2);
  });

  it('sends what was written during a dropout that the connection survived', async () => {
    live.start();
    await after(100);
    air.requests = false;
    write('milk');
    await after(3_000);
    expect(link().online).toBe(false);
    expect(pushed).toEqual([]);

    air.requests = true;
    await after(25_000);
    expect(pushed).toEqual(['milk']);
    expect(pendingCount(projects.active)).toBe(0);
    expect(link().online).toBe(true);
    expect(sockets).toHaveLength(1);
  });

  it('does not wait for the next ping if a single request got lost', async () => {
    live.start();
    await after(100);
    air.requests = false;
    write('milk');
    await vi.waitFor(() => expect(link().online).toBe(false));
    air.requests = true;
    await after(500);
    expect(pushed).toEqual(['milk']);
  });

  it('sends what was written with no reception at all', async () => {
    live.start();
    await after(100);
    Object.assign(air, { requests: false, sockets: false });
    write('milk');
    await after(5 * 60_000);
    expect(pushed).toEqual([]);
    Object.assign(air, { requests: true, sockets: true });
    await after(31_000);
    expect(pushed).toEqual(['milk']);
    expect(link().online).toBe(true);
  });

  it('stops for good when somebody is not in the project any more', async () => {
    live.start();
    await after(100);
    air.shutOut = true;
    sockets[0]!.drop();
    await after(10);
    expect(link().shutOut).toBe(true);
    await after(120_000);
    expect(sockets).toHaveLength(1);
    live.stop();
    live.start();
    await after(120_000);
    expect(link().shutOut).toBe(true);
    expect(sockets).toHaveLength(1);
  });

  it('asks again the next time, in case the server had only lost its memory for a while', async () => {
    live.start();
    await after(100);
    air.shutOut = true;
    sockets[0]!.drop();
    await after(10);
    write('milk');
    await after(60_000);
    expect(pushed).toEqual([]);
    air.shutOut = false;
    live.stop();
    live.start();
    await after(100);
    expect(link()).toMatchObject({ shutOut: false, online: true });
    expect(pushed).toEqual(['milk']);
    expect(sockets).toHaveLength(2);
  });
});

describe('when something is wrong', () => {
  it('does not blame the connection for what the server cannot do', async () => {
    live.start();
    await after(100);
    air.requests = false;
    await projects.sync(id);
    expect(link()).toMatchObject({ online: false, outage: false });
    Object.assign(air, { requests: true, trouble: 503 });
    await projects.sync(id);
    expect(link()).toMatchObject({ online: false, outage: true, problem: null });
    air.trouble = 0;
    await projects.sync(id);
    expect(link()).toMatchObject({ online: true, outage: false });
  });

  it('still hears from the others while the server takes nothing more', async () => {
    live.start();
    await after(100);
    air.full = true;
    write('n1');
    rev = 7;
    await projects.sync(id);
    expect(link()).toMatchObject({ online: false, outage: true });
    expect(projects.get(id)!.share!.rev).toBe(7);
    expect(pendingCount(projects.get(id)!)).toBe(1);
    air.full = false;
    await after(60_000);
    expect(pushed).toEqual(['n1']);
    expect(link()).toMatchObject({ online: true, outage: false });
  });
});
