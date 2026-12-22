/**
 * One shared project: its database, and the connections to it.
 *
 * What it does is the same code that runs on the Node server (see
 * ../../server/src/projectApi.ts). Here is only what differs: the project has a
 * database to itself, sleeps when nobody needs it, and leaves nothing behind
 * when it is deleted.
 */

import { DurableObject } from 'cloudflare:workers';
import { bringUpToDate, schemaVersion } from '../../server/src/migrate.js';
import { NO_SUCH_INVITE, ProjectApi, UNAUTHORIZED, bearerToken, refuse } from '../../server/src/projectApi.js';
import { CORE_SCHEMA_SQL, SCHEMA_VERSION } from '../../server/src/schema.js';
import { Store, newInviteCode, type AuthenticatedUser } from '../../server/src/store.js';
import { SyncEngine } from '../../server/src/sync.js';
import { Connections } from './connections.js';
import { ProjectDatabase } from './database.js';
import type { Env } from './env.js';
import { NO_SUCH_ROUTE, answer, isCall, readJson, respond } from './http.js';

/** Chats are kept by the phones here, which is why "archive" is not one of these. */
const FEATURES = ['invite-page', 'leave'] as const;

/** Rows in one answer. A project has little memory to put a big one together in. */
const MAX_PULL_ROWS = 1000;

/** More than a phone sends in one go. */
const MAX_PUSH_ROWS = 500;
const MAX_SYNC_BYTES = 8 * 1024 * 1024;

/**
 * What one project may write in a day, in the rows Cloudflare counts: about
 * four for every record, so there is room for one that has been in use for
 * years to be shared all at once. All projects together may write 100,000 on
 * the free plan, and a phone gone wrong should not use that up for everybody.
 */
const ROWS_A_DAY = 40_000;

/**
 * And what one may hold, as text about a hundred books. All of them together
 * have five gigabytes on the free plan.
 */
const MOST_BYTES = 100 * 1024 * 1024;

const ENOUGH_FOR_TODAY = refuse(
  429,
  'enough_for_today',
  'This project has taken in as much as it can in one day. The rest follows after midnight (UTC).',
);

const today = (): string => new Date().toISOString().slice(0, 10);

export class Project extends DurableObject<Env> {
  private readonly db: ProjectDatabase;
  private readonly store: Store;
  private readonly api: ProjectApi;
  private readonly connections: Connections;
  /** Whether there is a project here, rather than the place where one was. */
  private exists: boolean;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = new ProjectDatabase(ctx.storage);
    this.store = new Store(this.db);
    this.connections = new Connections(ctx);
    this.api = new ProjectApi(
      this.store,
      new SyncEngine(this.db, {
        maxPullRows: MAX_PULL_ROWS,
        maxPushRows: MAX_PUSH_ROWS,
        isFull: () => ctx.storage.sql.databaseSize > MOST_BYTES,
      }),
      this.connections,
      {
        features: FEATURES,
        signupSecret: env.SIGNUP_SECRET || null,
        issueInviteCode: (projectId) => this.issueInviteCode(projectId),
        retireInviteCode: (code) => this.retireInviteCode(code),
        eraseProject: () => this.erase(),
      },
    );

    const version = schemaVersion(this.db);
    this.exists = version > 0;
    if (this.exists && version !== SCHEMA_VERSION) bringUpToDate(this.db, CORE_SCHEMA_SQL);
  }

  override async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    if (isCall(request)) return this.pickUp(searchParams.get('token') ?? undefined);

    return respond(async () => {
      const body = await readJson(request, route === 'POST /api/sync' ? MAX_SYNC_BYTES : undefined);

      // Only now, because while a request is still arriving its sender can be
      // taken out, or the whole project be deleted.
      if (!this.exists && route !== 'POST /api/spaces') {
        return route === 'POST /api/spaces/join' ? NO_SUCH_INVITE : UNAUTHORIZED;
      }
      const user = this.whose(bearerToken(request.headers.get('authorization')));
      const isPush = user !== null && route === 'POST /api/sync';
      if (isPush && this.writtenToday >= ROWS_A_DAY) return ENOUGH_FOR_TODAY;
      const response = await this.api.handle({
        method: request.method,
        path: pathname,
        query: searchParams,
        body,
        user,
        newSpaceId: this.exists ? null : this.ctx.id.toString(),
      });
      if (isPush) this.keepCount();
      return response ?? (user ? NO_SUCH_ROUTE : UNAUTHORIZED);
    });
  }

  private get writtenToday(): number {
    const [day, rows] = String(this.db.prepare("SELECT value FROM meta WHERE key = 'written'").get()?.value).split(' ');
    return day === today() ? Number(rows) : 0;
  }

  /** In the database, because the project forgets everything else when it goes to sleep. */
  private keepCount(): void {
    const rows = this.db.countWritten();
    if (rows === 0) return;
    this.db
      .prepare("INSERT INTO meta (key, value) VALUES ('written', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(`${today()} ${this.writtenToday + rows + 1}`);
    // Which was one more, and is in there already.
    this.db.countWritten();
  }

  private whose(token: string | undefined): AuthenticatedUser | null {
    return this.exists ? this.store.authenticate(token) : null;
  }

  /** A phone wants to hear about changes as they happen. */
  private pickUp(token: string | undefined): Response {
    const user = this.whose(token);
    if (!user) return answer(UNAUTHORIZED);

    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.connections.add(ours, user);
    ours.send(this.api.greeting(user));
    return new Response(null, { status: 101, webSocket: theirs });
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    // What is still on its way from someone who has just been hung up on is not
    // from a person in this project any more.
    if (typeof message !== 'string' || socket.readyState !== WebSocket.OPEN) return;
    const reply = this.api.hear(this.connections.userOf(socket), message);
    if (reply) socket.send(reply);
  }

  override webSocketClose(socket: WebSocket): void {
    this.connections.ended(socket);
  }

  override webSocketError(socket: WebSocket): void {
    this.connections.ended(socket);
  }

  private async issueInviteCode(projectId: string): Promise<string> {
    const isNew = !this.exists;
    let code: string;
    do code = newInviteCode();
    while (!(await this.env.INVITES.getByName(code).claim(projectId)));

    // This is the point where a new project is certain to come about. A request
    // that was refused before it leaves nothing behind.
    if (isNew) {
      bringUpToDate(this.db, CORE_SCHEMA_SQL);
      this.exists = true;
    }
    return code;
  }

  private async retireInviteCode(code: string): Promise<void> {
    try {
      await this.env.INVITES.getByName(code).release(this.ctx.id.toString());
    } catch (error) {
      // It leads here and no further: a project only lets people in with the
      // code it has now.
      console.error('Could not clear away an invite code:', error);
    }
  }

  private async erase(): Promise<void> {
    await this.ctx.storage.deleteAll();
    this.exists = false;
  }
}
