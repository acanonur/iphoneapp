/** `npm run setup`, with a pretend `wrangler` that puts nothing online. */

import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Env } from '../src/env.js';
import { service } from './service.js';

const PRETEND_WRANGLER = `
const { appendFileSync, existsSync, writeFileSync } = require('node:fs');
const [command, ...args] = process.argv.slice(2);
appendFileSync('calls', command + '\\n');
if (command === 'whoami') process.exit(existsSync('signed-in') ? 0 : 1);
if (command === 'login') writeFileSync('signed-in', '');
if (command === 'deploy') {
  if (existsSync('unverified')) process.exit(1);
  writeFileSync('deployed', JSON.stringify(args));
  const entries = [{ type: 'wrangler-session' }, { type: 'deploy', targets: JSON.parse(process.env.TARGETS) }];
  writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, entries.map((entry) => JSON.stringify(entry) + '\\n').join(''));
}
`;

const server = service();
let origin = '';
beforeAll(async () => {
  ({ origin } = (await server.listen()).url);
});
afterAll(() => server.close());

let root = '';
const file = (path: string) => join(root, path);
const read = (path: string) => readFileSync(file(path), 'utf8');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mandalina-setup-'));
  mkdirSync(file('cloud/node_modules/wrangler/bin'), { recursive: true });
  mkdirSync(file('mobile'));
  copyFileSync(fileURLToPath(new URL('../setup.mjs', import.meta.url).href), file('cloud/setup.mjs'));
  writeFileSync(file('cloud/node_modules/wrangler/bin/wrangler.js'), PRETEND_WRANGLER);
  return () => rmSync(root, { recursive: true });
});

/** Runs it, and types an answer each time it asks for one. Without any left, that is Ctrl-D. */
function setUp(answers: string[], targets = [origin]): Promise<{ code: number | null; output: string }> {
  const child = spawn(process.execPath, [file('cloud/setup.mjs')], {
    env: { ...process.env, TARGETS: JSON.stringify(targets), SETUP_PATIENCE_MS: '1000' },
  });
  let output = '';
  const listen = (data: Buffer) => {
    output += data;
    if (!/: $/.test(String(data))) return;
    if (answers.length > 0) child.stdin.write(`${answers.shift()}\n`);
    else child.stdin.end();
  };
  child.stdout.on('data', listen);
  child.stderr.on('data', listen);
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, output })));
}

it('puts the service online, tries it out and tells the app', async () => {
  writeFileSync(file('mobile/.env'), '# mine\nORTAK_SERVER_URL=http://192.168.1.20:8788\nOTHER=kept');
  const { code, output } = await setUp(['', 'Ada "The Countess" Lovelace', 'not an address', 'help@example.com']);

  expect(output).toContain('Sharing works.');
  expect(output).toContain(`Privacy Policy URL   ${origin}/privacy`);
  expect(output).toContain('Until now it used http://192.168.1.20:8788, and projects that are shared already go on using that.');
  expect(code).toBe(0);
  expect(read('cloud/calls').split('\n')).toEqual(['whoami', 'login', 'deploy', '']);
  expect(JSON.parse(read('cloud/deployed'))).toEqual([
    '--var', 'CONTACT_NAME:Ada "The Countess" Lovelace', '--var', 'CONTACT_EMAIL:help@example.com',
  ]);
  expect(read('mobile/.env')).toBe(`# mine\nOTHER=kept\nORTAK_SERVER_URL=${origin}\n`);

  // Nothing is left of the project it tried things out with.
  const worker = server.getWorker<Env>();
  for (const id of await worker.listDurableObjectIds('PROJECTS')) {
    const sql = await worker.getDurableObjectStorage('PROJECTS', { id });
    expect(await sql.exec("SELECT name FROM sqlite_master WHERE name = 'spaces'")).toEqual([]);
  }
});

it('remembers the answers', async () => {
  await setUp(['Ada "The Countess" Lovelace', 'help@example.com']);
  const { code, output } = await setUp(['', 'other@example.com']);
  expect(code).toBe(0);
  expect(output).toContain('[Ada "The Countess" Lovelace]');
  expect(read('cloud/calls').split('\n')).toEqual(['whoami', 'login', 'deploy', 'whoami', 'deploy', '']);
  expect(JSON.parse(read('cloud/deployed'))).toEqual([
    '--var', 'CONTACT_NAME:Ada "The Countess" Lovelace', '--var', 'CONTACT_EMAIL:other@example.com',
  ]);
});

it('prefers a domain of your own, and saves it even if it cannot be reached yet', async () => {
  const targets = ['https://mandalina.example.workers.dev', 'nowhere.invalid (custom domain - zone id: 1) [production: enabled]'];
  const { code, output } = await setUp(['Ada', 'help@example.com'], targets);
  expect(output).toContain('cannot be reached from here yet');
  expect(code).toBe(1);
  expect(read('mobile/.env')).toBe('ORTAK_SERVER_URL=https://nowhere.invalid\n');
});

it('can be stopped at a question', async () => {
  const { code, output } = await setUp(['Ada']);
  expect(output.trimEnd()).toMatch(/\nStopped, and nothing has changed\. You can run `npm run setup` again at any time\.$/);
  expect(code).toBe(1);
  expect(read('cloud/calls').split('\n')).toEqual(['whoami', 'login', '']);
  expect(existsSync(file('cloud/.env'))).toBe(false);
});

it('changes nothing in the app when Cloudflare refuses', async () => {
  writeFileSync(file('cloud/unverified'), '');
  const { code, output } = await setUp(['Ada', 'help@example.com']);
  expect(output).toContain('It is not online yet.');
  expect(code).toBe(1);
  expect(existsSync(file('mobile/.env'))).toBe(false);
});
