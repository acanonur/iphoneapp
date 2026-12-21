import { beforeEach, describe, expect, it } from 'vitest';
import { Documents } from '../src/documents.js';
import { Folder } from './folder.js';

let folder: Folder;
let documents: Documents;
beforeEach(() => {
  folder = new Folder();
  documents = new Documents(folder);
});

/** What the app would find after being closed and opened again. */
const reopen = () => new Documents(folder);

describe('Documents', () => {
  it('reads back what it saved, after a restart too', async () => {
    documents.save('project-a', { n: 1 });
    documents.save('project-a', { n: 2 });
    expect(await documents.load('project-a')).toEqual({ status: 'ok', value: { n: 2 } });
    expect(await reopen().load('project-a')).toEqual({ status: 'ok', value: { n: 2 } });
  });

  it('tells never saved from saved', async () => {
    expect(await documents.load('project-a')).toEqual({ status: 'missing' });
  });

  it('keeps text in any alphabet, and stores it in none in particular', async () => {
    const value = { title: 'Alışveriş — Größe 🛒 \u2028', lone: '\ud83d' };
    documents.save('note', value);
    expect(await reopen().load('note')).toEqual({ status: 'ok', value });
    // eslint-disable-next-line no-control-regex
    expect([...folder.contents.values()].every((text) => /^[\x00-\x7e]*$/.test(text))).toBe(true);
  });

  it('falls back to the version before when the app dies halfway through a save', async () => {
    documents.save('project-a', { n: 1 });
    documents.save('project-a', { n: 2 });
    folder.killNextWrite = true;
    documents.save('project-a', { n: 3 });

    const next = reopen();
    expect(await next.load('project-a')).toEqual({ status: 'ok', value: { n: 2 } });
    next.save('project-a', { n: 4 });
    expect(await reopen().load('project-a')).toEqual({ status: 'ok', value: { n: 4 } });
  });

  it('says so when a save fails, and leaves the last good version', async () => {
    documents.save('project-a', { n: 1 });
    folder.space = 5;
    expect(() => documents.save('project-a', { n: 2, more: 'text' })).toThrow('disk full');
    expect(await reopen().load('project-a')).toEqual({ status: 'ok', value: { n: 1 } });

    folder.space = Infinity;
    documents.save('project-a', { n: 3 });
    expect(await documents.load('project-a')).toEqual({ status: 'ok', value: { n: 3 } });
  });

  it('never keeps more than two versions', () => {
    for (let n = 0; n < 50; n++) documents.save('project-a', { n });
    expect(folder.contents.size).toBe(2);
    const next = reopen();
    for (let n = 0; n < 5; n++) next.save('project-a', { n });
    expect(folder.contents.size).toBe(2);
  });

  it('goes on working when old versions cannot be tidied away', async () => {
    folder.readOnly = true;
    for (let n = 0; n < 5; n++) documents.save('project-a', { n });
    expect(await reopen().load('project-a')).toEqual({ status: 'ok', value: { n: 4 } });
    folder.readOnly = false;
    documents.save('project-a', { n: 5 });
    expect(folder.contents.size).toBe(2);
  });

  it('reports a document nothing can be read from, without touching it', async () => {
    folder.contents.set('project-a.7.json', '{"n":');
    const next = reopen();
    expect(await next.load('project-a')).toEqual({ status: 'damaged' });
    expect(folder.contents.get('project-a.7.json')).toBe('{"n":');
  });

  it('lists documents by name, and ignores files that are not its own', () => {
    documents.save('project-b', {});
    documents.save('project-a', {});
    documents.save('device', {});
    folder.contents.set('.DS_Store', '');
    folder.contents.set('notes.txt', '');
    expect(reopen().names('project-')).toEqual(['project-a', 'project-b']);
    expect(reopen().names()).toEqual(['device', 'project-a', 'project-b']);
  });

  it('does not mix up documents that start the same', async () => {
    documents.save('project-1', { id: 1 });
    documents.save('project-10', { id: 10 });
    documents.remove('project-1');
    expect(await reopen().load('project-1')).toEqual({ status: 'missing' });
    expect(await reopen().load('project-10')).toEqual({ status: 'ok', value: { id: 10 } });
  });
});
