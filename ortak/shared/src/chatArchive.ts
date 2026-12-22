/**
 * The chat archive: WhatsApp conversations kept so the useful bits stop
 * scrolling away.
 *
 * It normally lives on the phone that imported it and nowhere else. A group
 * chat is other people's words as much as yours, it is far bigger than
 * everything else in the app put together, and it is worth reading back with no
 * signal. A household that runs its own server can keep one archive there for
 * everybody instead; the screens cannot tell the difference except by asking
 * `place`.
 */

import type { ApiError, ProjectClient } from './client.js';
import type { Documents } from './documents.js';
import { deviceOffset, type UtcOffset } from './localTime.js';
import { parseSearchQuery, plainSearchText, queryTerms, snippetFor, type SearchHit } from './search.js';
import {
  chatNameFromFilename,
  parseWhatsAppExport,
  stableHash,
  type DateOrder,
  type ParsedMessageKind,
  type ParseResult,
} from './whatsapp.js';

export interface ImportInput {
  content: string;
  filename?: string;
  chatName?: string;
  /** How far the clock was from UTC where the export was made. */
  utcOffsetMinutes?: UtcOffset;
  dateOrder?: DateOrder;
}

/** What importing a file would do, before it is done. */
export interface ImportPreview {
  chatName: string;
  messageCount: number;
  participants: string[];
  firstAt: number | null;
  lastAt: number | null;
  dateOrder: DateOrder;
  dateOrderAmbiguous: boolean;
  warnings: string[];
  sample: { sentAt: number; author: string | null; body: string; kind: ParsedMessageKind }[];
}

export interface ImportResult {
  chatName: string;
  messageCount: number;
  addedCount: number;
  duplicateCount: number;
}

export interface ArchiveChat {
  chatName: string;
  messageCount: number;
  firstAt: number;
  lastAt: number;
  starredCount: number;
}

export interface ArchiveMessageRow {
  id: string;
  chatName: string;
  author: string | null;
  sentAt: number;
  body: string;
  kind: string;
  mediaName: string | null;
  starred: boolean;
}

export interface KeptMessage {
  body: string;
  chatName?: string;
  author?: string;
  sentAt?: number;
}

export interface ChatArchive {
  /** Who else can read it: nobody, or everyone in the project. */
  readonly place: 'phone' | 'server';
  /** Throws `NotAChatError` when the file is something else. */
  preview(input: ImportInput): Promise<ImportPreview>;
  import(input: ImportInput): Promise<ImportResult>;
  /** Keep one forwarded message. */
  keep(message: KeptMessage): Promise<void>;
  /** Most recently active first. */
  chats(): Promise<ArchiveChat[]>;
  /** A window of one chat, oldest first: what came just before a moment, or just after one, or last. */
  messages(params: {
    chat: string;
    before?: number;
    after?: number;
    limit: number;
  }): Promise<{ messages: ArchiveMessageRow[]; hasMore: boolean }>;
  search(query: string, limit: number): Promise<SearchHit[]>;
  /** Delete a chat for good. Missing where that is not this phone's to do. */
  remove?(chatName: string): Promise<void>;
}

export class NotAChatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotAChatError';
  }
}

export const KEPT_MESSAGES_CHAT = 'Saved messages';

/** Read an export and work out what the chat is called. */
export function readChatExport(input: ImportInput): { chatName: string; parsed: ParseResult } {
  const parsed = parseWhatsAppExport(input.content, {
    utcOffsetMinutes: input.utcOffsetMinutes ?? 0,
    dateOrder: input.dateOrder,
    filename: input.filename,
  });
  const chatName =
    input.chatName?.trim() ||
    parsed.chatName ||
    (input.filename ? chatNameFromFilename(input.filename) : null) ||
    'Imported chat';

  if (parsed.messages.length === 0) {
    throw new NotAChatError(parsed.warnings[0] ?? 'No messages could be read from this file.');
  }
  return { chatName, parsed };
}

export function describeImport(chatName: string, parsed: ParseResult): ImportPreview {
  return {
    chatName,
    messageCount: parsed.messages.length,
    participants: parsed.participants,
    firstAt: parsed.firstAt,
    lastAt: parsed.lastAt,
    dateOrder: parsed.dateOrder,
    dateOrderAmbiguous: parsed.dateOrderAmbiguous,
    warnings: parsed.warnings,
    sample: parsed.messages.slice(0, 5).map((m) => ({
      sentAt: m.sentAt,
      author: m.author,
      body: m.body.slice(0, 200),
      kind: m.kind,
    })),
  };
}

// ---------------------------------------------------------------------------
// On this phone
// ---------------------------------------------------------------------------

interface StoredMessage {
  id: string;
  author: string | null;
  sentAt: number;
  body: string;
  kind: ParsedMessageKind;
  mediaName: string | null;
  starred?: boolean;
}

/** What one file on the phone holds. */
interface Part {
  chatName: string;
  messages: StoredMessage[];
}

/** A message in memory, with its searchable text once somebody has searched. */
interface Held extends StoredMessage {
  plain?: string;
}

/**
 * Messages per file, and per step when going through all of them. Small enough
 * that the screen can be redrawn between two steps.
 */
const PART_SIZE = 4000;
const NAME_PREFIX = 'chat-';
const KEPT_PREFIX = `${NAME_PREFIX}kept-`;

/** Let whatever is waiting — a spinner, a tap — have its turn. */
const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export class PhoneArchive implements ChatArchive {
  readonly place = 'phone';

  private readonly chatsByName = new Map<string, Held[]>();
  /** File name → chat name, for knowing what to delete. */
  private readonly files = new Map<string, string>();
  private loading: Promise<void> | null = null;

  constructor(
    private readonly documents: Documents,
    private readonly newId: () => string,
  ) {}

  /** Read the files the first time anyone asks, not when the app starts. */
  private load(): Promise<void> {
    this.loading ??= (async () => {
      for (const name of this.documents.names(NAME_PREFIX)) {
        const loaded = await this.documents.load<Part>(name);
        if (loaded.status === 'ok') this.hold(name, loaded.value);
        await pause();
      }
      for (const messages of this.chatsByName.values()) sortByTime(messages);
    })();
    return this.loading;
  }

  private hold(file: string, part: Part): void {
    this.files.set(file, part.chatName);
    const messages = this.chatsByName.get(part.chatName) ?? [];
    // One at a time: spreading tens of thousands of arguments overflows the stack.
    for (const message of part.messages) messages.push(message);
    this.chatsByName.set(part.chatName, messages);
  }

  async preview(input: ImportInput): Promise<ImportPreview> {
    await pause();
    const { chatName, parsed } = readChatExport({ utcOffsetMinutes: deviceOffset, ...input });
    return describeImport(chatName, parsed);
  }

  async import(input: ImportInput): Promise<ImportResult> {
    await this.load();
    await pause();
    const { chatName, parsed } = readChatExport({ utcOffsetMinutes: deviceOffset, ...input });

    // Ids come from the message itself, so importing a newer export of the same
    // chat adds only what is new. Only within one chat, though: the same good
    // wishes sent to two groups are two messages.
    const known = new Set((this.chatsByName.get(chatName) ?? []).map((message) => message.id));
    const fresh: StoredMessage[] = [];
    for (const message of parsed.messages) {
      const id = `wa-${message.fingerprint}`;
      if (known.has(id)) continue;
      known.add(id);
      fresh.push({
        id,
        author: message.author,
        sentAt: message.sentAt,
        body: message.body,
        kind: message.kind,
        mediaName: message.mediaName,
      });
    }

    for (let start = 0; start < fresh.length; start += PART_SIZE) {
      const part = { chatName, messages: fresh.slice(start, start + PART_SIZE) };
      const name = `${NAME_PREFIX}${this.newId()}`;
      this.documents.save(name, part);
      this.hold(name, part);
      await pause();
    }
    sortByTime(this.chatsByName.get(chatName) ?? []);

    return {
      chatName,
      messageCount: parsed.messages.length,
      addedCount: fresh.length,
      duplicateCount: parsed.messages.length - fresh.length,
    };
  }

  async keep(input: KeptMessage): Promise<void> {
    await this.load();
    const chatName = input.chatName?.trim() || KEPT_MESSAGES_CHAT;
    const message: StoredMessage = {
      id: this.newId(),
      author: input.author?.trim() || null,
      sentAt: input.sentAt ?? Date.now(),
      body: input.body,
      kind: 'message',
      mediaName: null,
      starred: true,
    };

    const name = `${KEPT_PREFIX}${stableHash(chatName)}`;
    const messages = this.chatsByName.get(chatName) ?? [];
    const kept = messages.filter((held) => held.starred).map(({ plain: _plain, ...stored }) => stored);
    this.documents.save(name, { chatName, messages: [...kept, message] } satisfies Part);

    this.files.set(name, chatName);
    this.chatsByName.set(chatName, messages);
    messages.push(message);
    sortByTime(messages);
  }

  async chats(): Promise<ArchiveChat[]> {
    await this.load();
    return [...this.chatsByName]
      .filter(([, messages]) => messages.length > 0)
      .map(([chatName, messages]) => ({
        chatName,
        messageCount: messages.length,
        firstAt: messages[0]!.sentAt,
        lastAt: messages[messages.length - 1]!.sentAt,
        starredCount: messages.filter((message) => message.starred).length,
      }))
      .sort((a, b) => b.lastAt - a.lastAt);
  }

  async messages(params: {
    chat: string;
    before?: number;
    after?: number;
    limit: number;
  }): Promise<{ messages: ArchiveMessageRow[]; hasMore: boolean }> {
    await this.load();
    const all = this.chatsByName.get(params.chat) ?? [];
    const { before, after, limit } = params;
    const { messages, hasMore } =
      after === undefined
        ? lastOf(before === undefined ? all : all.filter((message) => message.sentAt < before), limit)
        : firstOf(all.filter((message) => message.sentAt > after), limit);

    return {
      messages: messages.map(({ plain: _plain, ...message }) => ({
        ...message,
        chatName: params.chat,
        starred: Boolean(message.starred),
      })),
      hasMore,
    };
  }

  /**
   * Newest first. In a chat the last time something came up is nearly always
   * the one being looked for.
   */
  async search(query: string, limit: number): Promise<SearchHit[]> {
    await this.load();
    const phrases = parseSearchQuery(query);
    if (phrases.length === 0) return [];
    const patterns = phrases.map(({ words, prefix }) => {
      // Folded words are only letters and digits, so nothing needs escaping.
      const body = words.join('[^\\p{L}\\p{N}\\p{Co}]+');
      return new RegExp(
        `(?<![\\p{L}\\p{N}\\p{Co}])${body}${prefix ? '' : '(?![\\p{L}\\p{N}\\p{Co}])'}`,
        'u',
      );
    });

    const found: { chatName: string; message: Held }[] = [];
    let steps = 0;
    for (const [chatName, messages] of this.chatsByName) {
      const about = plainSearchText(chatName);
      for (const message of messages) {
        if (++steps % PART_SIZE === 0) await pause();
        message.plain ??= plainSearchText(`${message.body}\n${message.author ?? ''}`);
        const text = message.plain;
        const matches = phrases.every(
          (phrase, i) =>
            // Looking for the letters first is far quicker than the full rule.
            (phrase.words.every((word) => text.includes(word)) && patterns[i]!.test(text)) ||
            patterns[i]!.test(about),
        );
        if (matches) found.push({ chatName, message });
      }
    }

    const terms = queryTerms(query);
    return found
      .reverse()
      .sort((a, b) => b.message.sentAt - a.message.sentAt)
      .slice(0, limit)
      .map(({ chatName, message }) => ({
        entityId: message.id,
        kind: 'archiveMessages',
        title: chatName,
        snippet: snippetFor(message.body, terms),
        context: [message.author, chatName].filter(Boolean).join(' '),
        sortAt: message.sentAt,
        score: 0,
      }));
  }

  async remove(chatName: string): Promise<void> {
    await this.load();
    for (const [file, name] of this.files) {
      if (name !== chatName) continue;
      this.documents.remove(file);
      this.files.delete(file);
    }
    this.chatsByName.delete(chatName);
  }
}

function sortByTime(messages: Held[]): void {
  messages.sort((a, b) => a.sentAt - b.sentAt);
}

// Exports are often only accurate to the minute. The next page starts before or
// after "this time", so a minute has to be on one page or the other.

function lastOf<T extends { sentAt: number }>(messages: T[], limit: number): { messages: T[]; hasMore: boolean } {
  let start = Math.max(0, messages.length - limit);
  while (start > 0 && messages[start - 1]!.sentAt === messages[start]!.sentAt) start--;
  return { messages: messages.slice(start), hasMore: start > 0 };
}

function firstOf<T extends { sentAt: number }>(messages: T[], limit: number): { messages: T[]; hasMore: boolean } {
  let end = Math.min(limit, messages.length);
  while (end < messages.length && messages[end]!.sentAt === messages[end - 1]!.sentAt) end++;
  return { messages: messages.slice(0, end), hasMore: end < messages.length };
}

// ---------------------------------------------------------------------------
// On the project's own server
// ---------------------------------------------------------------------------

/** A server can only be told one number. */
function withFixedOffset(input: ImportInput): ImportInput & { utcOffsetMinutes: number } {
  const { utcOffsetMinutes = deviceOffset } = input;
  return {
    ...input,
    utcOffsetMinutes: typeof utcOffsetMinutes === 'number' ? utcOffsetMinutes : utcOffsetMinutes(Date.now()),
  };
}

/** A server gives no more messages than this in one go. */
const MOST_AT_ONCE = 500;

export class ServerArchive implements ChatArchive {
  readonly place = 'server';

  constructor(private readonly client: ProjectClient) {}

  async preview(input: ImportInput): Promise<ImportPreview> {
    try {
      return await this.client.previewImport(withFixedOffset(input));
    } catch (error) {
      if ((error as ApiError).code === 'no_messages') throw new NotAChatError((error as ApiError).message);
      throw error;
    }
  }

  import(input: ImportInput): Promise<ImportResult> {
    return this.client.runImport(withFixedOffset(input));
  }

  async keep(message: KeptMessage): Promise<void> {
    await this.client.saveArchiveMessage(message);
  }

  async chats(): Promise<ArchiveChat[]> {
    return (await this.client.archiveChats()).chats;
  }

  async messages(params: {
    chat: string;
    before?: number;
    after?: number;
    limit: number;
  }): Promise<{ messages: ArchiveMessageRow[]; hasMore: boolean }> {
    if (params.after === undefined) return this.client.archiveMessages(params);

    // A server starts from the newest, so go back from there until it has no
    // more in between.
    const wanted = { chat: params.chat, after: params.after, limit: MOST_AT_ONCE };
    let page = await this.client.archiveMessages(wanted);
    let skipped = false;
    while (page.hasMore) {
      page = await this.client.archiveMessages({ ...wanted, before: page.messages[0]!.sentAt });
      skipped = true;
    }
    const { messages, hasMore } = firstOf(page.messages, params.limit);
    return { messages, hasMore: hasMore || skipped };
  }

  async search(query: string, limit: number): Promise<SearchHit[]> {
    return (await this.client.search(query, { kinds: ['archiveMessages'], limit })).hits;
  }
}
