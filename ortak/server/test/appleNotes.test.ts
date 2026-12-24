/** `scripts/sync-notes-to-apple-notes.sh`, with a pretend Notes app in place of a Mac's. */

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const SCRIPT = fileURLToPath(new URL('../../scripts/sync-notes-to-apple-notes.sh', import.meta.url).href);

/** As in the real one, a note is called what its first line says. */
const PRETEND_OSASCRIPT = `#!/usr/bin/env node
const { existsSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
if (existsSync(process.env.HOME + '/busy')) {
  rmSync(process.env.HOME + '/busy');
  process.exit(1);
}
const [script, folder, id, title, body] = process.argv.slice(3);
const notes = JSON.parse(readFileSync(process.env.HOME + '/notes.json', 'utf8'));
const inFolder = notes.filter((note) => note.folder === folder);
if (folder === undefined) {
  const asked = /^tell application "Notes" to exists folder "(.+)"$/.exec(script)[1];
  console.log(notes.some((note) => note.folder === asked));
} else if (id === undefined) {
  for (const note of inFolder) {
    const name = /<h1>(.*?)<.h1>/.exec(note.body)[1];
    console.log(note.id + '\\t' + name.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
  }
} else {
  const note = id ? inFolder.find((note) => note.id === id) : { folder, id: 'copy ' + (notes.length + 1) };
  if (!id) notes.push(note);
  note.body = body;
  console.log(note.id);
  writeFileSync(process.env.HOME + '/notes.json', JSON.stringify(notes));
}
`;

interface Copy {
  folder: string;
  id: string;
  body: string;
}

let home = '';
let url = '';
let token = '';

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'mandalina-notes-'));
  writeFileSync(join(home, 'osascript'), PRETEND_OSASCRIPT, { mode: 0o755 });
  writeFileSync(join(home, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o755 });
  inNotes([]);
  const app = buildApp({ ...loadConfig({}), dbPath: ':memory:' });
  url = await app.fastify.listen({ port: 0, host: '127.0.0.1' });
  token = (await post('/api/spaces', { spaceName: 'Flat', userName: 'Ada' })).token;
  return async () => {
    await app.close();
    rmSync(home, { recursive: true });
  };
});

async function post(path: string, body: unknown): Promise<{ token: string }> {
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
  return (await fetch(url + path, { method: 'POST', headers, body: JSON.stringify(body) })).json() as never;
}

let now = 0;
const inApp = (notes: Record<string, [title: string, body: string] | null>) =>
  post('/api/sync', {
    changes: {
      notes: Object.entries(notes).map(([id, note]) => ({
        id, updatedAt: ++now, deleted: !note, title: note?.[0] ?? '', body: note?.[1] ?? '',
      })),
    },
  });

/** Puts copies into Notes that an older version of the script has made there. */
const inNotes = (copies: Copy[]) => writeFileSync(join(home, 'notes.json'), JSON.stringify(copies));
const copies = () => JSON.parse(readFileSync(join(home, 'notes.json'), 'utf8')) as Copy[];
const texts = () => Object.fromEntries(copies().map((copy) => [copy.id, copy.body]));

function run(...args: string[]): Promise<string> {
  const child = spawn('bash', [SCRIPT, ...args], {
    env: { HOME: home, PATH: `${home}:${process.env.PATH}`, ORTAK_URL: url, ORTAK_TOKEN: token },
  });
  let output = '';
  child.stdout.on('data', (data) => (output += data));
  child.stderr.on('data', (data) => (output += data));
  return new Promise((resolve) => child.on('close', () => resolve(output)));
}

it('keeps notes apart that have the same title, or none', async () => {
  await inApp({
    plumber: ['Plumber', '0171 123'],
    wifi: ['', 'the wifi code'],
    meter: ['', 'the gas meter'],
    ada: ['Ideas', 'from Ada'],
    ben: ['Ideas', 'from Ben'],
  });
  const all = {
    'copy 1': '<h1>Plumber</h1>0171 123',
    'copy 2': '<h1>Untitled</h1>the wifi code',
    'copy 3': '<h1>Untitled</h1>the gas meter',
    'copy 4': '<h1>Ideas</h1>from Ada',
    'copy 5': '<h1>Ideas</h1>from Ben',
  };
  expect(await run()).toContain('5 created, 0 updated');
  expect(texts()).toEqual(all);
  expect(await run()).toContain('0 created, 5 updated');
  expect(texts()).toEqual(all);

  // One gets another name, one goes, and a new one has the name of that.
  await inApp({ ada: ['Ideas for Rome', 'from Ada'], wifi: null, new: ['', 'the alarm code'] });
  expect(await run()).toContain('1 created, 4 updated');
  expect(texts()).toEqual({
    ...all,
    'copy 4': '<h1>Ideas for Rome</h1>from Ada',
    'copy 6': '<h1>Untitled</h1>the alarm code',
  });
});

it('goes on with the copies that older versions have made', async () => {
  const older = [
    { folder: 'Hane', id: 'old plumber', body: '<h1>Plumber</h1>0171 123' },
    { folder: 'Hane', id: 'old ideas', body: '<h1>Ideas</h1>from Ben' },
    { folder: 'Hane', id: 'old rent', body: '<h1>Rent</h1>deleted in Mandalina since' },
    { folder: 'Notes', id: 'my own', body: '<h1>Plumber</h1>written by hand' },
  ];
  inNotes(older);
  await inApp({
    plumber: ['Plumber', '0171 456'],
    ada: ['Ideas', 'from Ada'],
    ben: ['Ideas', 'from Ben'],
  });

  expect(await run()).toContain('1 created, 2 updated in the “Hane” folder');
  const after = {
    'old plumber': '<h1>Plumber</h1>0171 456',
    'old ideas': '<h1>Ideas</h1>from Ben',
    'old rent': '<h1>Rent</h1>deleted in Mandalina since',
    'my own': '<h1>Plumber</h1>written by hand',
    'copy 5': '<h1>Ideas</h1>from Ada',
  };
  expect(texts()).toEqual(after);

  // From then on it knows them, so a new note leaves a copy alone that is not its own.
  await inApp({ rent: ['Rent', '900 euros'] });
  await run();
  expect(texts()).toEqual({ ...after, 'copy 6': '<h1>Rent</h1>900 euros' });
});

it('starts no second folder when Notes does not answer', async () => {
  inNotes([{ folder: 'Hane', id: 'old plumber', body: '<h1>Plumber</h1>0171 123' }]);
  await inApp({ plumber: ['Plumber', '0171 456'] });

  writeFileSync(join(home, 'busy'), '');
  expect(await run()).toContain('Could not look into Notes.');
  expect(await run()).toContain('0 created, 1 updated in the “Hane” folder');
});

it('finds the copies again when Notes has been set up anew', async () => {
  await inApp({ ada: ['Ideas', 'from Ada'], ben: ['Ideas', 'from Ben'], sum: ['1 < 2 & 3', '<b>'] });
  await run();
  inNotes(copies().map((copy) => ({ ...copy, id: `new ${copy.id}` })));

  expect(await run()).toContain('0 created, 3 updated');
  expect(copies().map((copy) => copy.body).sort()).toEqual([
    '<h1>1 &lt; 2 &amp; 3</h1>&lt;b&gt;', '<h1>Ideas</h1>from Ada', '<h1>Ideas</h1>from Ben',
  ]);
});

it('fills several folders, and makes a copy again that somebody has deleted', async () => {
  await inApp({ plumber: ['Plumber', '0171 123'] });
  await run();
  await run('Family');
  expect(await run()).toContain('0 created, 1 updated in the “Mandalina” folder');
  expect(copies().map((copy) => copy.folder)).toEqual(['Mandalina', 'Family']);

  inNotes(copies().filter((copy) => copy.folder === 'Family'));
  expect(await run()).toContain('1 created, 0 updated');
  expect(copies().map((copy) => copy.folder)).toEqual(['Family', 'Mandalina']);
});

it('stays with the folder it has filled since the app was called Hane', async () => {
  await inApp({ plumber: ['Plumber', '0171 123'] });
  await run('Hane');
  const support = join(home, 'Library/Application Support');
  cpSync(join(support, 'Mandalina'), join(support, 'Hane'), { recursive: true });
  rmSync(join(support, 'Mandalina'), { recursive: true });

  await inApp({ plumber: ['The new plumber', '0171 456'], rent: ['Rent', '900 euros'] });
  expect(await run()).toContain('1 created, 1 updated in the “Hane” folder');
  expect(copies()).toEqual([
    { folder: 'Hane', id: 'copy 1', body: '<h1>The new plumber</h1>0171 456' },
    { folder: 'Hane', id: 'copy 2', body: '<h1>Rent</h1>900 euros' },
  ]);
  expect(existsSync(join(support, 'Mandalina'))).toBe(false);
});
