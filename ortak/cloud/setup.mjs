/**
 * Puts the sharing service online, and tells the app where it is.
 *
 * Run it with `npm run setup`, and again whenever something here has changed.
 * It remembers the answers, and what people have shared stays as it is.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const here = fileURLToPath(new URL('.', import.meta.url));
const wrangler = join(here, 'node_modules/wrangler/bin/wrangler.js');
const ownSettings = join(here, '.env');
const appSettings = join(here, '../mobile/.env');

/** How long a brand-new address gets to become known. */
const PATIENCE_MS = Number(process.env.SETUP_PATIENCE_MS ?? 180_000);

/** Something the person at the keyboard can do something about. */
class Problem extends Error {}

const say = (...lines) => console.log(['', ...lines].join('\n'));

main().catch((error) => {
  if (!(error instanceof Problem)) throw error;
  console.error(`\n✗ ${error.message}\n`);
  process.exitCode = 1;
});

async function main() {
  checkTools();
  say(
    'This puts the service behind shared projects online, with Cloudflare.',
    'You need an account there. The free plan is enough to start with.',
  );
  signIn();
  const contact = await askForContact();
  const address = putOnline(contact);

  const before = readSettings(appSettings).ORTAK_SERVER_URL;
  saveSettings(appSettings, { ORTAK_SERVER_URL: address });
  say(`✓ Online: ${address}`, '  The app uses this address from the next time you build it.');
  if (before && before !== address) {
    console.log(`  Until now it used ${before}, and projects that are shared already go on using that.`);
  }

  say('Trying it out. With a new address this can take a few minutes.');
  await untilReachable(address);
  await shareSomething(address);
  say(
    '✓ Two pretend phones shared a project and deleted it again. Sharing works.',
    '',
    'What is left to do:',
    '',
    '  1. Read what is promised in your name, and change it if it is not right:',
    `       ${address}/privacy`,
    '  2. Build the app again, by pressing ▶ in Xcode. Only then does it know the new address.',
    '  3. App Store Connect asks for these two addresses:',
    `       Privacy Policy URL   ${address}/privacy`,
    `       Support URL          ${address}/`,
    '',
  );
}

function checkTools() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 16)) {
    throw new Problem(`This needs Node.js 22.16 or newer, and you have ${process.versions.node}. Get it from https://nodejs.org`);
  }
  if (!existsSync(wrangler)) throw new Problem('Run `npm ci` in this folder first.');
}

function run(args, { env, ...options } = {}) {
  return spawnSync(process.execPath, [wrangler, ...args], {
    cwd: here,
    stdio: 'inherit',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', ...env },
    ...options,
  });
}

function signIn() {
  if (run(['whoami', '--json'], { stdio: 'ignore' }).status === 0) return;
  say('A page opens in your browser. Sign in there, or make an account, and allow access.');
  if (run(['login']).status !== 0) throw new Problem('That did not work. Run `npm run setup` to try again.');
}

async function askForContact() {
  const known = readSettings(ownSettings);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl-C and Ctrl-D close it. Left to itself, that ends in a stack trace.
  const stop = () => {
    say('', 'Stopped, and nothing has changed. You can run `npm run setup` again at any time.', '');
    process.exit(1);
  };
  prompt.once('close', stop);
  const ask = async (question, current, isAnswer) => {
    for (;;) {
      const answer = (await prompt.question(`  ${question}${current ? ` [${current}]` : ''}: `)).trim() || current;
      if (answer && isAnswer(answer)) return answer;
    }
  };

  say('Who is behind this? Both go on the help page and the privacy policy, for everyone to see.');
  if (known.CONTACT_NAME) console.log('Press Enter to leave them as they are.');
  const CONTACT_NAME = await ask('Your name, or your company’s', known.CONTACT_NAME, () => true);
  const CONTACT_EMAIL = await ask('E-mail address for questions', known.CONTACT_EMAIL, (text) => /^\S+@\S+\.\S+$/.test(text));
  prompt.off('close', stop);
  prompt.close();

  const contact = { CONTACT_NAME, CONTACT_EMAIL };
  saveSettings(ownSettings, contact);
  return contact;
}

/** Returns the address it can be reached at. */
function putOnline(contact) {
  say(
    'Putting it online. If Cloudflare asks you to choose a workers.dev subdomain, pick it with care:',
    'it is part of every invite link, and apps that are already installed cannot follow you to another.',
    '',
  );
  const folder = mkdtempSync(join(tmpdir(), 'mandalina-'));
  const record = join(folder, 'deploy.ndjson');
  try {
    const vars = Object.entries(contact).flatMap(([name, value]) => ['--var', `${name}:${value}`]);
    if (run(['deploy', ...vars], { env: { WRANGLER_OUTPUT_FILE_PATH: record } }).status !== 0) {
      throw new Problem(
        'It is not online yet. The reason is above. If it says that your e-mail address is not verified, open the\n' +
          '  message you got from Cloudflare and confirm it. Then run `npm run setup` again.',
      );
    }
    const entries = readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    const targets = entries.find(({ type }) => type === 'deploy')?.targets ?? [];
    // A domain of your own comes first, once there is one in wrangler.jsonc.
    const domain = targets.map((target) => /^(\S+) \(custom domain/.exec(target)?.[1]).find(Boolean);
    const address = domain ? `https://${domain}` : targets.find((target) => /^https?:/.test(target));
    if (!address) throw new Problem('It is online, but Cloudflare did not say where. Look for the address above.');
    return address;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function untilReachable(address) {
  for (const giveUp = Date.now() + PATIENCE_MS; Date.now() < giveUp; await wait(3_000)) {
    const response = await fetch(`${address}/health`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (response?.ok) return;
  }
  throw new Problem(
    'It is online, but cannot be reached from here yet. It can take half an hour until a new address is known\n' +
      '  everywhere. Run `npm run setup` again later to see whether sharing works.',
  );
}

/** What two phones would do, from the invitation to the last one leaving. */
async function shareSomething(address) {
  const signupSecret = readSettings(appSettings).ORTAK_SIGNUP_SECRET;
  const tokens = [];

  const call = async (method, path, { token, ...body } = {}) => {
    const response = await fetch(address + path, {
      method,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: method === 'POST' ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${answer.message ?? ''}`);
    return answer;
  };

  try {
    const first = await call('POST', '/api/spaces', { spaceName: 'Setup', userName: 'One', signupSecret });
    tokens.push(first.token);
    const { inviteCode } = first.space;
    const second = await call('POST', '/api/spaces/join', { inviteCode, userName: 'Two', signupSecret });
    tokens.unshift(second.token);

    const line = new WebSocket(`${address.replace(/^http/, 'ws')}/api/ws?token=${second.token}`);
    const hears = (type) =>
      new Promise((resolve, reject) => {
        line.addEventListener('message', ({ data }) => JSON.parse(data).type === type && resolve());
        line.addEventListener('error', () => reject(new Error('The live connection does not open')));
        setTimeout(() => reject(new Error('Nothing comes through on the live connection')), 20_000).unref();
      });
    await hears('hello');
    const note = { id: 'setup', updatedAt: Date.now(), deleted: false, title: 'It works', body: '' };
    await Promise.all([hears('rev'), call('POST', '/api/sync', { token: first.token, changes: { notes: [note] } })]);
    line.close();

    const { changes } = await call('GET', '/api/sync?since=0', { token: second.token });
    if (changes.notes?.[0]?.title !== note.title) throw new Error('What one phone wrote did not reach the other');
    while (tokens.length > 0) await call('DELETE', '/api/me', { token: tokens.shift() });
  } catch (error) {
    throw new Problem(`It is online, but sharing does not work yet.\n  ${error.message}\n  Wait a few minutes, then run \`npm run setup\` again.`);
  } finally {
    for (const token of tokens) await call('DELETE', '/api/me', { token }).catch(() => undefined);
  }
}

function readSettings(path) {
  return existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
}

/** Changes these settings in the file, and leaves the rest of it alone. */
function saveSettings(path, settings) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').trimEnd().split('\n') : [];
  const others = lines.filter((line) => !(/^\s*(?:export\s+)?(\w+)\s*=/.exec(line)?.[1] in settings));
  const ours = Object.entries(settings).map(([name, value]) => `${name}=${quoted(value)}`);
  writeFileSync(path, `${[...others, ...ours].join('\n').trimStart()}\n`);
}

function quoted(text) {
  if (/^[\w.:/@+-]+$/.test(text)) return text;
  const mark = ['"', "'", '`'].find((candidate) => !text.includes(candidate));
  return mark ? mark + text + mark : `"${text.replaceAll('"', '')}"`;
}
