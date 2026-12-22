/**
 * The API of a shared project, whatever is serving it.
 *
 * Making a project, joining it, keeping it in step and leaving it again. The
 * Node server and the hosted service answer these requests with exactly this
 * code. What differs between them — where the database is, who holds the open
 * connections, how an invite code leads to its project — is passed in.
 */

import { ENTITY_KINDS, type EntityKind, type PresenceEntry } from '../../shared/src/types.js';
import { ValidationError } from './entities.js';
import { newId, type AuthenticatedUser, type Store } from './store.js';
import type { SyncEngine } from './sync.js';

export interface ApiRequest {
  method: string;
  /** Without the query, e.g. "/api/sync". */
  path: string;
  query: URLSearchParams;
  body: unknown;
  /** Whoever the request's token belongs to, or null. */
  user: AuthenticatedUser | null;
  /**
   * Only from a host that has a place of its own for every project: the id of
   * the one started here, or null when there is one here already.
   */
  newSpaceId?: string | null;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

/** What the API needs from whoever holds the open connections. */
export interface Realtime {
  /** Tell everyone in a project that there is news to pull. */
  publishRev(spaceId: string, rev: number, exceptUserId?: string): void;
  setPresence(spaceId: string, userId: string, name: string, context: string): void;
  clearPresence(spaceId: string, userId: string): void;
  presenceFor(spaceId: string): PresenceEntry[];
  /** Hang up on someone who is no longer in the project. */
  disconnect(spaceId: string, userId: string): void;
}

export interface ProjectHost {
  /** What this server can do beyond the basics, so the app knows what to offer. */
  features: readonly string[];
  /** When set, making or joining a project needs it too. */
  signupSecret: string | null;
  /** A code nobody else has, already leading to this project. */
  issueInviteCode(spaceId: string): string | Promise<string>;
  /** Called with a code that must stop leading anywhere. */
  retireInviteCode(code: string): void | Promise<void>;
  /** The last person has left: remove every trace. */
  eraseProject(spaceId: string): void | Promise<void>;
  /** Somebody leaves and wants what they added deleted: whatever this host keeps besides the records. */
  eraseTraces?(userId: string): void;
}

/**
 * More people than any household, and few enough that a leaked invite code
 * cannot be used to fill a project with strangers.
 */
const MAX_MEMBERS = 20;
const NAME_MAX = 100;
const CONTEXT_MAX = 100;

/** Routes that work without a token, because they are how you get one. */
export const OPEN_ROUTES: ReadonlySet<string> = new Set(['POST /api/spaces', 'POST /api/spaces/join']);

const ok = (body: unknown, status = 200): ApiResponse => ({ status, body });
export const refuse = (status: number, error: string, message: string): ApiResponse => ({
  status,
  body: { error, message },
});

export const UNAUTHORIZED = refuse(401, 'unauthorized', 'Missing or invalid token.');
export const NO_SUCH_INVITE = refuse(
  404,
  'not_found',
  'This invite does not work any more, or was mistyped. Ask for a new one.',
);

/** Presence older than this is dropped: someone has left the shop or the app. */
export const PRESENCE_TTL_MS = 90_000;

/** The token out of an `Authorization: Bearer …` header. */
export function bearerToken(header: string | null | undefined): string | undefined {
  const [scheme, token] = header?.trim().split(/\s+/) ?? [];
  return scheme?.toLowerCase() === 'bearer' ? token : undefined;
}

/** The answer for an app that does not know the server's own secret, if it has one. */
export function signupRefused(body: unknown, secret: string | null): ApiResponse | null {
  if (!secret || property(body, 'signupSecret') === secret) return null;
  return refuse(403, 'forbidden', 'This server only accepts its own version of the app.');
}

export function property(body: unknown, name: string): unknown {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[name] : undefined;
}

function requiredText(body: unknown, name: string, max: number): string {
  const value = property(body, name);
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new ValidationError(`"${name}" is required`);
  if (text.length > max) throw new ValidationError(`"${name}" is longer than ${max} characters`);
  return text;
}

/** What a phone calls its attempt to get in, unless it is too old to say. */
export function attemptIn(body: unknown): string | null {
  const value = property(body, 'attempt');
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^[\w-]{1,100}$/.test(value)) {
    throw new ValidationError('"attempt" must be 1-100 characters of [A-Za-z0-9_-]');
  }
  return value;
}

function currency(body: unknown): string {
  const value = property(body, 'baseCurrency');
  if (value === undefined) return 'EUR';
  if (typeof value !== 'string' || !/^[A-Za-z]{3}$/.test(value)) {
    throw new ValidationError('"baseCurrency" must be a three-letter code');
  }
  return value.toUpperCase();
}

export class ProjectApi {
  constructor(
    private readonly store: Store,
    private readonly sync: SyncEngine,
    private readonly realtime: Realtime,
    private readonly host: ProjectHost,
  ) {}

  /** Answer a request, or return null when it is not one of these routes. */
  async handle(request: ApiRequest): Promise<ApiResponse | null> {
    const route = `${request.method} ${request.path}`;

    if (route === 'POST /api/spaces') return this.create(request);
    if (route === 'POST /api/spaces/join') return this.join(request);

    const answer = this.memberRoute(route);
    if (!answer) return null;
    return request.user ? answer(request, request.user) : UNAUTHORIZED;
  }

  private memberRoute(
    route: string,
  ): ((request: ApiRequest, user: AuthenticatedUser) => ApiResponse | Promise<ApiResponse>) | null {
    switch (route) {
      case 'GET /api/sync':
        return (request, user) => this.pull(request, user);
      case 'POST /api/sync':
        return (request, user) => this.push(request, user);
      case 'GET /api/me':
        return (_request, user) => ok(this.describe(user));
      case 'POST /api/me':
        return (request, user) => this.renameSelf(request, user);
      case 'DELETE /api/me':
        return (request, user) => this.remove(user, user.id, request.query.get('content') === 'remove');
      case 'POST /api/spaces/rename':
        return (request, user) => this.renameProject(request, user);
      case 'POST /api/spaces/rotate-invite':
        return (_request, user) => this.rotateInvite(user);
      case 'POST /api/presence':
        return (request, user) => this.presence(request, user);
      default: {
        // Anyone in the project can do this. Phones get lost and apps get
        // reinstalled, and what is left behind is a person nobody is any more,
        // still taking turns at the bins.
        const member = /^DELETE \/api\/members\/([\w-]{1,64})$/.exec(route)?.[1];
        return member ? (_request, user) => this.remove(user, member, false) : null;
      }
    }
  }

  // -- getting in ------------------------------------------------------------

  private async create(request: ApiRequest): Promise<ApiResponse> {
    const refused = signupRefused(request.body, this.host.signupSecret);
    if (refused) return refused;

    const name = requiredText(request.body, 'spaceName', NAME_MAX);
    const userName = requiredText(request.body, 'userName', NAME_MAX);
    const baseCurrency = currency(request.body);
    const attempt = attemptIn(request.body);

    // A place that was made for this project has nothing in it to look through.
    if (!request.newSpaceId) {
      const started = attempt && this.store.memberByAttempt(attempt);
      if (started) return this.admit(started.spaceId, userName, attempt);
      if (request.newSpaceId === null) return refuse(409, 'conflict', 'This project has been started already.');
    }

    const id = request.newSpaceId ?? newId();
    const inviteCode = await this.host.issueInviteCode(id);
    this.store.createSpace(name, baseCurrency, { id, inviteCode });
    return this.admit(id, userName, attempt);
  }

  private join(request: ApiRequest): ApiResponse {
    const refused = signupRefused(request.body, this.host.signupSecret);
    if (refused) return refused;

    const code = requiredText(request.body, 'inviteCode', 20);
    const userName = requiredText(request.body, 'userName', NAME_MAX);

    const attempt = attemptIn(request.body);

    const spaceId = this.store.findSpaceByInviteCode(code);
    if (!spaceId) return NO_SUCH_INVITE;
    const isInAlready = attempt !== null && this.store.memberByAttempt(attempt)?.spaceId === spaceId;
    if (!isInAlready && this.store.listMembers(spaceId).length >= MAX_MEMBERS) {
      return refuse(409, 'project_full', 'This project already has as many people as it can hold.');
    }

    const response = this.admit(spaceId, userName, attempt);
    // So whoever sent the invite sees them arrive.
    this.realtime.publishRev(spaceId, this.sync.touch(spaceId));
    return response;
  }

  private admit(spaceId: string, userName: string, attempt: string | null): ApiResponse {
    const { user, token } = this.store.addMember(spaceId, userName, attempt);
    return ok(
      {
        space: this.spaceInfo(spaceId),
        user,
        // Shown once; the phone stores it and it is never returned again.
        token,
        features: this.host.features,
      },
      201,
    );
  }

  // -- who is here -----------------------------------------------------------

  private spaceInfo(spaceId: string): {
    id: string;
    name: string;
    baseCurrency: string;
    inviteCode: string;
  } {
    const space = this.store.getSpace(spaceId)!;
    return {
      id: space.id,
      name: space.name,
      baseCurrency: space.baseCurrency,
      inviteCode: space.inviteCode,
    };
  }

  private describe(user: AuthenticatedUser): Record<string, unknown> {
    return {
      user,
      space: this.spaceInfo(user.spaceId),
      members: this.store.listMembers(user.spaceId),
      rev: this.sync.currentRev(user.spaceId),
      presence: this.realtime.presenceFor(user.spaceId),
      features: this.host.features,
    };
  }

  private renameSelf(request: ApiRequest, user: AuthenticatedUser): ApiResponse {
    this.store.renameMember(user.id, requiredText(request.body, 'name', NAME_MAX));
    this.realtime.publishRev(user.spaceId, this.sync.touch(user.spaceId));
    return ok({ ok: true, members: this.store.listMembers(user.spaceId) });
  }

  private renameProject(request: ApiRequest, user: AuthenticatedUser): ApiResponse {
    this.store.renameSpace(user.spaceId, requiredText(request.body, 'name', NAME_MAX));
    this.realtime.publishRev(user.spaceId, this.sync.touch(user.spaceId));
    return ok({ ok: true, space: this.spaceInfo(user.spaceId) });
  }

  private async rotateInvite(user: AuthenticatedUser): Promise<ApiResponse> {
    const inviteCode = await this.host.issueInviteCode(user.spaceId);
    // Read after the wait: somebody else may have changed it meanwhile, and it
    // is the code being replaced that has to stop working.
    const previous = this.store.getSpace(user.spaceId)!.inviteCode;
    this.store.setInviteCode(user.spaceId, inviteCode);
    await this.host.retireInviteCode(previous);
    this.realtime.publishRev(user.spaceId, this.sync.touch(user.spaceId));
    return ok({ inviteCode });
  }

  /**
   * Leave the project, or take someone out of it.
   *
   * There are no accounts, so this is also how somebody deletes themselves:
   * their name, their token and their busy times always go, and everything they
   * added goes too if they ask. When nobody is left, nothing is.
   */
  private async remove(
    user: AuthenticatedUser,
    memberId: string,
    everything: boolean,
  ): Promise<ApiResponse> {
    const { spaceId } = user;
    const members = this.store.listMembers(spaceId);
    if (!members.some((member) => member.id === memberId)) {
      return refuse(404, 'not_found', 'That person is not in this project.');
    }

    if (members.length === 1) {
      const { inviteCode } = this.store.getSpace(spaceId)!;
      this.realtime.disconnect(spaceId, memberId);
      // Before anything that takes a while, or somebody could still join.
      await this.host.eraseProject(spaceId);
      await this.host.retireInviteCode(inviteCode);
      return ok({ ok: true, projectDeleted: true });
    }

    this.sync.withdraw(spaceId, memberId, everything);
    if (everything) this.host.eraseTraces?.(memberId);
    this.store.removeMember(memberId);
    this.realtime.clearPresence(spaceId, memberId);
    // Someone who was taken out is told as well, because it can take a while for
    // a phone to notice that it was hung up on. It asks what is new, and learns
    // that it is not in here any more. Someone who left knows already.
    this.realtime.publishRev(spaceId, this.sync.touch(spaceId), user.id === memberId ? memberId : undefined);
    this.realtime.disconnect(spaceId, memberId);
    return ok({ ok: true, projectDeleted: false });
  }

  // -- keeping in step -------------------------------------------------------

  private pull(request: ApiRequest, user: AuthenticatedUser): ApiResponse {
    const revision = (name: string): number => {
      const value = Number(request.query.get(name));
      return Number.isFinite(value) ? value : 0;
    };
    const wanted = request.query.get('kinds')?.split(',');
    const kinds = wanted ? ENTITY_KINDS.filter((kind) => wanted.includes(kind)) : ENTITY_KINDS;

    return ok({
      ...this.sync.pull(user.spaceId, revision('since'), kinds, revision('heard')),
      // Small enough to send every time, and it spares the app a second kind of
      // "something changed" to listen for.
      space: this.spaceInfo(user.spaceId),
      members: this.store.listMembers(user.spaceId),
      features: this.host.features,
    });
  }

  private push(request: ApiRequest, user: AuthenticatedUser): ApiResponse {
    const changes = property(request.body, 'changes');
    if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) {
      throw new ValidationError('"changes" is required');
    }

    const result = this.sync.push(
      user.spaceId,
      user.id,
      changes as Partial<Record<EntityKind, unknown[]>>,
    );
    if (Object.keys(result.applied).length > 0) {
      // Everybody's phone, this person's included: they may have restored a
      // backup and be using two. The one that sent this is about to hear the
      // same from its next pull, and leaves it at that.
      this.realtime.publishRev(user.spaceId, result.rev);
    }
    return ok(result);
  }

  /** Heartbeat: "I'm in the shop". Repeated by the app while the screen is open. */
  private presence(request: ApiRequest, user: AuthenticatedUser): ApiResponse {
    const context = property(request.body, 'context');
    if (typeof context !== 'string') throw new ValidationError('"context" is required');
    this.announce(user, context);
    return ok({ entries: this.realtime.presenceFor(user.spaceId) });
  }

  private announce(user: AuthenticatedUser, context: string): void {
    const text = context.slice(0, CONTEXT_MAX).trim();
    // An empty context means "I've stopped looking at that". Storing it left the
    // other phone showing a blank presence chip forever.
    if (text) this.realtime.setPresence(user.spaceId, user.id, user.name, text);
    else this.realtime.clearPresence(user.spaceId, user.id);
  }

  // -- the open connection ---------------------------------------------------

  /** The first thing a phone hears once connected. */
  greeting(user: AuthenticatedUser): string {
    return JSON.stringify({ type: 'hello', rev: this.sync.currentRev(user.spaceId), userId: user.id });
  }

  /** React to something a phone said over its connection; returns the answer, if any. */
  hear(user: AuthenticatedUser, raw: string): string | null {
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return null;
    }

    const type = property(message, 'type');
    if (type === 'ping') {
      return JSON.stringify({ type: 'pong', rev: this.sync.currentRev(user.spaceId) });
    }
    const context = property(message, 'context');
    if (type === 'presence' && typeof context === 'string') this.announce(user, context);
    return null;
  }
}
