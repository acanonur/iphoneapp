/**
 * Talking to the server that keeps a shared project.
 *
 * Every method throws `ApiError` on failure. Whoever calls these treats a
 * network error as "we're offline, try again later" rather than as something to
 * show: the app is built to work without a connection and catch up after.
 */

import type { ArchiveChat, ArchiveMessageRow, ImportPreview, ImportResult } from './chatArchive.js';
import { normaliseServerUrl } from './invite.js';
import type { SearchHit } from './search.js';
import type { EntityKind, Member, PresenceEntry } from './types.js';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** True when retrying later might work (offline, server restarting or busy). */
  get isTransient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  /** True when the server no longer knows this phone. */
  get isRefused(): boolean {
    return this.status === 401;
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;
/** Imports carry a whole chat history, so they get much longer. */
const IMPORT_TIMEOUT_MS = 120_000;
/** What gets through on the slowest line that is worth waiting for. */
const CHARS_PER_MS = 5;

export interface SpaceInfo {
  id: string;
  name: string;
  baseCurrency: string;
  inviteCode: string;
}

export interface Session {
  space: SpaceInfo;
  user: Member;
  token: string;
  /** What the server can do beyond sharing. A server too old to say leaves it out. */
  features?: string[];
}

export interface Membership {
  user: Member;
  space: SpaceInfo;
  members: Member[];
  rev: number;
  presence: PresenceEntry[];
  features?: string[];
}

export interface PullAnswer {
  rev: number;
  serverTime: number;
  changes: Partial<Record<EntityKind, Record<string, unknown>[]>>;
  /** There was more than fits in one answer. */
  more?: boolean;
  /** Set if this phone has seen what is lost: how far the backup went that was put back. */
  backupRev?: number;
  /** Sent along with every pull, except by servers from before that. */
  space?: SpaceInfo;
  members?: Member[];
  features?: string[];
}

export interface PushAnswer {
  rev: number;
  serverTime: number;
  applied: Partial<Record<EntityKind, string[]>>;
  stale: Partial<Record<EntityKind, string[]>>;
  /** Not taken, because they are not `basedOn` what somebody else has made of them since. */
  conflicts?: Partial<Record<EntityKind, string[]>>;
  errors: { kind: EntityKind; id: string | null; message: string }[];
}

export class ProjectClient {
  readonly url: string;

  constructor(
    serverUrl: string,
    private readonly token: string | null = null,
  ) {
    this.url = normaliseServerUrl(serverUrl) ?? '';
  }

  /** WebSocket endpoint, with the token in the query — RN can't set headers on a handshake. */
  socketUrl(): string | null {
    if (!this.token) return null;
    const ws = this.url.replace(/^http/i, 'ws');
    return `${ws}/api/ws?token=${encodeURIComponent(this.token)}`;
  }

  private async request<T>(
    path: string,
    init: { method?: string; body?: string; timeoutMs?: number } = {},
  ): Promise<T> {
    const { timeoutMs = DEFAULT_TIMEOUT_MS, ...rest } = init;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      // Only declare a JSON body when there is one. Fastify rejects a request
      // that announces `content-type: application/json` and then sends nothing
      // with "Body cannot be empty", which turned every DELETE in this client
      // into a silent 400.
      const headers: Record<string, string> = {
        ...(rest.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      };

      const response = await fetch(`${this.url}${path}`, { ...rest, signal: controller.signal, headers });

      const text = await response.text();
      const isJson = (response.headers.get('content-type') ?? '').includes('json');
      const body: unknown = isJson && text ? JSON.parse(text) : text;

      if (!response.ok) {
        const detail = body as { error?: string; message?: string };
        throw new ApiError(
          detail?.message ?? `Request failed (${response.status})`,
          response.status,
          detail?.error ?? null,
        );
      }
      // Every route answers in JSON. Anything else came from whatever is in the
      // way: a hotel's sign-in page, a proxy's own idea of an error.
      if (!isJson) throw new ApiError('Something other than the server answered.', 0);

      return body as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // AbortError and TypeError both mean "we didn't reach the server".
      const message = error instanceof Error ? error.message : 'Network request failed';
      throw new ApiError(message, 0);
    } finally {
      clearTimeout(timer);
    }
  }

  private post<T>(path: string, body: unknown, timeoutMs?: number): Promise<T> {
    return this.request<T>(path, { method: 'POST', body: JSON.stringify(body), timeoutMs });
  }

  // -- getting in, and out again ---------------------------------------------

  // `attempt` stays the same when somebody tries again because the answer never
  // came. Then the server knows them, if it was only the answer that got lost.

  createSpace(input: {
    spaceName: string;
    userName: string;
    baseCurrency?: string;
    signupSecret?: string;
    attempt?: string;
  }): Promise<Session> {
    return this.post('/api/spaces', input);
  }

  joinSpace(input: {
    inviteCode: string;
    userName: string;
    signupSecret?: string;
    attempt?: string;
  }): Promise<Session> {
    return this.post('/api/spaces/join', input);
  }

  me(): Promise<Membership> {
    return this.request('/api/me');
  }

  /** `removeMine` also takes back everything this person added. */
  leave(removeMine: boolean): Promise<{ ok: true; projectDeleted: boolean }> {
    return this.request(`/api/me${removeMine ? '?content=remove' : ''}`, { method: 'DELETE' });
  }

  removeMember(memberId: string): Promise<{ ok: true }> {
    return this.request(`/api/members/${encodeURIComponent(memberId)}`, { method: 'DELETE' });
  }

  renameSelf(name: string): Promise<{ members: Member[] }> {
    return this.post('/api/me', { name });
  }

  renameSpace(name: string): Promise<{ space: SpaceInfo }> {
    return this.post('/api/spaces/rename', { name });
  }

  rotateInvite(): Promise<{ inviteCode: string }> {
    return this.post('/api/spaces/rotate-invite', {});
  }

  // -- keeping in step -------------------------------------------------------

  /** `heard` is how far the server was when it last answered, where that is further than `since`. */
  pull(since: number, kinds?: readonly EntityKind[], heard = since): Promise<PullAnswer> {
    const params = new URLSearchParams({ since: String(since) });
    if (heard > since) params.set('heard', String(heard));
    if (kinds?.length) params.set('kinds', kinds.join(','));
    return this.request(`/api/sync?${params.toString()}`);
  }

  push(changes: Partial<Record<EntityKind, unknown[]>>): Promise<PushAnswer> {
    const body = JSON.stringify({ changes });
    // On a slow line a big batch takes its time, and giving up too soon would
    // mean sending all of it again.
    const timeoutMs = DEFAULT_TIMEOUT_MS + body.length / CHARS_PER_MS;
    return this.request('/api/sync', { method: 'POST', body, timeoutMs });
  }

  presence(context: string): Promise<{ entries: PresenceEntry[] }> {
    return this.post('/api/presence', { context });
  }

  // -- the chat archive, on servers that keep one ----------------------------

  search(
    query: string,
    options: { kinds?: EntityKind[]; limit?: number } = {},
  ): Promise<{ query: string; total: number; hits: SearchHit[] }> {
    const params = new URLSearchParams({ q: query });
    if (options.kinds?.length) params.set('kinds', options.kinds.join(','));
    if (options.limit) params.set('limit', String(options.limit));
    return this.request(`/api/search?${params.toString()}`);
  }

  previewImport(input: {
    content: string;
    filename?: string;
    utcOffsetMinutes?: number;
  }): Promise<ImportPreview> {
    return this.post('/api/archive/import', { ...input, dryRun: true }, IMPORT_TIMEOUT_MS);
  }

  runImport(input: {
    content: string;
    filename?: string;
    chatName?: string;
    utcOffsetMinutes?: number;
    dateOrder?: 'dmy' | 'mdy' | 'ymd';
  }): Promise<ImportResult> {
    return this.post('/api/archive/import', input, IMPORT_TIMEOUT_MS);
  }

  saveArchiveMessage(input: {
    body: string;
    chatName?: string;
    author?: string;
    sentAt?: number;
  }): Promise<{ id: string; chatName: string; sentAt: number }> {
    return this.post('/api/archive/messages', input);
  }

  archiveChats(): Promise<{ chats: ArchiveChat[] }> {
    return this.request('/api/archive/chats');
  }

  archiveMessages(params: {
    chat: string;
    before?: number;
    after?: number;
    limit?: number;
  }): Promise<{ messages: ArchiveMessageRow[]; hasMore: boolean }> {
    const query = new URLSearchParams({ chat: params.chat });
    if (params.before) query.set('before', String(params.before));
    if (params.after) query.set('after', String(params.after));
    if (params.limit) query.set('limit', String(params.limit));
    return this.request(`/api/archive/messages?${query.toString()}`);
  }
}
