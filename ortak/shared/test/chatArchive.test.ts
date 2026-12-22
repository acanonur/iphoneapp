import { beforeEach, describe, expect, it } from 'vitest';
import { NotAChatError, PhoneArchive } from '../src/chatArchive.js';
import { Documents } from '../src/documents.js';
import { Folder } from './folder.js';

const FAMILY = [
  '16.08.2025, 14:03 - Ada: Der Klempner heißt Yılmaz',
  '16.08.2025, 14:03 - Deniz: tesisatçı geliyor',
  '16.08.2025, 14:03 - Ada: super',
  '17.08.2025, 09:00 - Deniz: E-Mail an den Vermieter ist raus',
  '18.08.2025, 10:30 - Ada: Wir brauchen neue Schlüssel',
].join('\n');

let folder: Folder;
let archive: PhoneArchive;
let nextId = 0;
const open = () => new PhoneArchive(new Documents(folder), () => `id-${nextId++}`);
beforeEach(() => {
  folder = new Folder();
  archive = open();
});

const importChat = (content: string, chatName = 'Family') => archive.import({ content, chatName });
const bodies = async (query: string) => (await archive.search(query, 50)).map((hit) => hit.snippet);

describe('PhoneArchive', () => {
  it('shows what a file holds before keeping any of it', async () => {
    const preview = await archive.preview({ content: FAMILY, filename: 'WhatsApp Chat with Family.txt' });
    expect(preview).toMatchObject({ chatName: 'Family', messageCount: 5, participants: ['Ada', 'Deniz'] });
    expect(preview.sample).toHaveLength(5);
    expect(await archive.chats()).toEqual([]);
    expect(folder.contents.size).toBe(0);
  });

  it('says so when a file is not a chat', async () => {
    await expect(archive.preview({ content: 'Dear diary' })).rejects.toThrow(NotAChatError);
    await expect(archive.import({ content: 'Dear diary' })).rejects.toThrow(NotAChatError);
  });

  it('is still there after the app is closed', async () => {
    await importChat(FAMILY);
    archive = open();
    expect(await archive.chats()).toMatchObject([{ chatName: 'Family', messageCount: 5, starredCount: 0 }]);
    const { messages } = await archive.messages({ chat: 'Family', limit: 50 });
    expect(messages[0]).toMatchObject({ author: 'Ada', body: 'Der Klempner heißt Yılmaz', kind: 'message' });
  });

  it('adds only what is new when the same chat is exported again', async () => {
    await importChat(FAMILY);
    archive = open();
    const later = `${FAMILY}\n19.08.2025, 08:00 - Deniz: Danke`;
    expect(await importChat(later)).toMatchObject({ messageCount: 6, addedCount: 1, duplicateCount: 5 });
    expect((await archive.chats())[0]!.messageCount).toBe(6);
  });

  it('keeps the same words sent to two groups in both', async () => {
    const wish = '01.01.2025, 00:01 - Ada: Mutlu yıllar!';
    await importChat(wish, 'Family');
    expect(await importChat(wish, 'Work')).toMatchObject({ addedCount: 1 });
    expect((await archive.chats()).map((c) => c.messageCount)).toEqual([1, 1]);
  });

  it('pages back through a chat without losing messages from the same minute', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => {
      const minute = String(Math.floor(i / 7)).padStart(2, '0');
      return `16.08.2025, 14:${minute} - Ada: message ${i}`;
    });
    await importChat(lines.join('\n'));

    const seen: string[] = [];
    let before: number | undefined;
    for (let page = 0; page < 40; page++) {
      const { messages, hasMore } = await archive.messages({ chat: 'Family', limit: 5, before });
      seen.unshift(...messages.map((m) => m.body));
      before = messages[0]?.sentAt;
      if (!hasMore) break;
    }
    expect(seen).toEqual(lines.map((_, i) => `message ${i}`));

    // And on again from the one in the middle, as after opening a search result.
    const [found] = await archive.search('message 20', 1);
    const upToIt = await archive.messages({ chat: 'Family', limit: 5, before: found!.sortAt + 1 });
    expect(upToIt.messages.map((m) => m.id)).toContain(found!.entityId);
    const later: string[] = [];
    let after = found!.sortAt;
    for (let page = 0; page < 40; page++) {
      const { messages, hasMore } = await archive.messages({ chat: 'Family', limit: 5, after });
      later.push(...messages.map((m) => m.body));
      after = messages.at(-1)!.sentAt;
      if (!hasMore) break;
    }
    expect([upToIt.messages.at(-1)!.body, ...later]).toEqual(seen.slice(20));
    expect(await archive.messages({ chat: 'Family', limit: 5, after })).toEqual({ messages: [], hasMore: false });
  });

  it('finds words the way they are typed, newest first', async () => {
    await importChat(FAMILY);
    expect(await bodies('tesisatci')).toEqual(['tesisatçı geliyor']);
    expect(await bodies('yilmaz')).toEqual(['Der Klempner heißt Yılmaz']);
    expect(await bodies('schluss')).toEqual(['Wir brauchen neue Schlüssel']);
    expect(await bodies('e-mail vermieter')).toEqual(['E-Mail an den Vermieter ist raus']);
    expect(await bodies('"der klempner"')).toEqual(['Der Klempner heißt Yılmaz']);
    // By who wrote it, and by which chat it was in.
    expect(await bodies('ada')).toEqual(['Wir brauchen neue Schlüssel', 'super', 'Der Klempner heißt Yılmaz']);
    expect(await bodies('family super')).toEqual(['super']);
  });

  it('does not find the middle of a word, or half of a quoted one', async () => {
    await importChat(FAMILY);
    expect(await bodies('mieter')).toEqual([]);
    expect(await bodies('"der klemp"')).toEqual([]);
    expect(await bodies('klempner schlüssel')).toEqual([]);
    expect(await bodies('   ')).toEqual([]);
    expect(await bodies('.*')).toEqual([]);
  });

  it('keeps single messages, marked and searchable', async () => {
    await archive.keep({ body: 'Plumber: 0171 234567' });
    await archive.keep({ body: 'Wi-Fi is on the fridge', author: 'Ada' });
    archive = open();
    expect(await archive.chats()).toMatchObject([
      { chatName: 'Saved messages', messageCount: 2, starredCount: 2 },
    ]);
    expect(await bodies('plumb')).toEqual(['Plumber: 0171 234567']);
  });

  it('deletes a chat for good, and only that one', async () => {
    await importChat(FAMILY, 'Family');
    await importChat(FAMILY, 'Work');
    await archive.keep({ body: 'Kept', chatName: 'Family' });
    await archive.remove('Family');
    archive = open();
    expect((await archive.chats()).map((c) => c.chatName)).toEqual(['Work']);
    expect([...folder.contents.values()].join()).not.toContain('Kept');
  });

  it('copes with years of a busy group', async () => {
    const lines = Array.from({ length: 30_000 }, (_, i) => {
      const at = new Date(Date.UTC(2020, 0, 1, 0, i));
      const p = (n: number) => String(n).padStart(2, '0');
      const date = `${p(at.getUTCDate())}.${p(at.getUTCMonth() + 1)}.${at.getUTCFullYear()}`;
      return `${date}, ${p(at.getUTCHours())}:${p(at.getUTCMinutes())} - Ada: message number ${i}`;
    });
    expect(await importChat(lines.join('\n'))).toMatchObject({ addedCount: 30_000 });
    archive = open();
    expect((await archive.chats())[0]!.messageCount).toBe(30_000);
    expect(await bodies('29999')).toEqual(['message number 29999']);
  });
});
