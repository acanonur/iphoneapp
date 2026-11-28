import { describe, expect, it } from 'vitest';
import { POLL_MS, startScreenshotDriver, type DriverDeps } from '../src/dev/screenshotDriver';

/**
 * A scripted conversation between the app and the screenshot script's server.
 * `answers` are what /command returns, one per poll; after the last one the
 * server keeps repeating it. `wait` counts polls and stops the driver after
 * `polls` of them, so a test cannot run away.
 */
function run(options: { server?: string | null; answers: unknown[]; polls: number; failShow?: boolean; failFirstFetch?: boolean }) {
  const log: string[] = [];
  let polled = 0;
  let stop: () => void = () => undefined;
  let finished: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });

  const deps: DriverDeps = {
    readServer: async () => (options.server === undefined ? 'http://127.0.0.1:1234' : options.server),
    getJson: async (url) => {
      log.push(`GET ${url}`);
      if (url.endsWith('/command')) {
        if (options.failFirstFetch && polled === 0) throw new Error('connection refused');
        return options.answers[Math.min(polled, options.answers.length - 1)];
      }
      return {};
    },
    show: async (path) => {
      log.push(`SHOW ${path}`);
      if (options.failShow) throw new Error('no such route');
    },
    wait: async (ms) => {
      log.push(`WAIT ${ms}`);
      polled += 1;
      if (polled >= options.polls) {
        stop();
        finished();
      }
    },
  };

  stop = startScreenshotDriver(deps);
  // When the driver never starts polling (no server), nothing calls wait: give it a moment instead.
  return Promise.race([done, new Promise<void>((resolve) => setTimeout(resolve, 30))]).then(() => {
    stop();
    return log;
  });
}

describe('screenshot driver', () => {
  it('does nothing unless the script switched it on', async () => {
    const log = await run({ server: null, answers: [{ n: 1, path: '/make' }], polls: 3 });
    expect(log).toEqual([]);
  });

  it('shows a requested screen once, then tells the script it is up', async () => {
    const log = await run({ answers: [{ n: 1, path: '/make' }], polls: 3 });
    // The same request is repeated on every poll, but is acted on only the first time.
    expect(log.filter((line) => line.startsWith('SHOW'))).toEqual(['SHOW /make']);
    expect(log.filter((line) => line.includes('/ack'))).toEqual(['GET http://127.0.0.1:1234/ack?n=1']);
    // The acknowledgement comes after the screen is shown, never before.
    expect(log.indexOf('SHOW /make')).toBeLessThan(log.indexOf('GET http://127.0.0.1:1234/ack?n=1'));
  });

  it('follows a sequence of requests in order, each acknowledged', async () => {
    const log = await run({
      answers: [{ n: 0, path: '' }, { n: 1, path: '/' }, { n: 1, path: '/' }, { n: 2, path: '/recipe/starter-kisir' }, { n: 3, path: '/shopping' }],
      polls: 6,
    });
    expect(log.filter((line) => line.startsWith('SHOW'))).toEqual(['SHOW /', 'SHOW /recipe/starter-kisir', 'SHOW /shopping']);
    expect(log.filter((line) => line.includes('/ack'))).toEqual([
      'GET http://127.0.0.1:1234/ack?n=1',
      'GET http://127.0.0.1:1234/ack?n=2',
      'GET http://127.0.0.1:1234/ack?n=3',
    ]);
  });

  it('ignores the empty "nothing yet" answer, a stale number and malformed answers', async () => {
    const log = await run({
      answers: [{ n: 0, path: '' }, null, 'oops', { n: 'x', path: '/make' }, { path: '/make' }, { n: 2, path: '/make' }, { n: 1, path: '/shopping' }],
      polls: 8,
    });
    expect(log.filter((line) => line.startsWith('SHOW'))).toEqual(['SHOW /make']);
  });

  it('keeps asking after the script is unreachable', async () => {
    const log = await run({ answers: [{ n: 1, path: '/make' }], polls: 4, failFirstFetch: true });
    expect(log.filter((line) => line.startsWith('SHOW'))).toEqual(['SHOW /make']);
  });

  it('does not acknowledge a screen it failed to show, and keeps going', async () => {
    const log = await run({ answers: [{ n: 1, path: '/nowhere' }], polls: 3, failShow: true });
    expect(log.filter((line) => line.includes('/ack'))).toEqual([]);
    expect(log.filter((line) => line.startsWith('WAIT'))).toHaveLength(3);
  });

  it('asks about every POLL_MS milliseconds', async () => {
    const log = await run({ answers: [{ n: 0, path: '' }], polls: 2 });
    expect(log.filter((line) => line.startsWith('WAIT'))).toEqual([`WAIT ${POLL_MS}`, `WAIT ${POLL_MS}`]);
  });
});
