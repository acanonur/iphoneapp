import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import type { Config } from './config.js';
import { Store, openDatabaseWithStatus } from './db.js';
import { newInviteCode } from './store.js';
import { SyncEngine } from './sync.js';
import { SearchIndex } from './search.js';
import { Hub } from './hub.js';
import { OPEN_ROUTES, ProjectApi, UNAUTHORIZED, bearerToken } from './projectApi.js';
import { PAGE_HEADERS, homePage, invitePage } from './pages.js';
import { privacyPage } from './privacy.js';
import { ValidationError } from './entities.js';
import type { Ctx } from './context.js';
import { registerArchiveRoutes } from './routes/archive.js';
import { registerTripRoutes } from './routes/trips.js';
import { registerShoppingRoutes } from './routes/shopping.js';
import { registerCalendarRoutes } from './routes/calendar.js';
import { registerAvailabilityRoutes } from './routes/availability.js';
import { fetchLinkPreview, UnsafeUrlError } from './linkPreview.js';
import { ENTITY_KINDS, type EntityKind } from '../../shared/src/types.js';

export interface App {
  fastify: FastifyInstance;
  ctx: Ctx;
  close: () => Promise<void>;
}

/**
 * What this server offers on top of sharing: it keeps imported chats for the
 * whole project, and it has the page an invite link opens.
 */
const FEATURES = ['archive', 'invite-page', 'leave'] as const;

const HOUR = 3600_000;

export function buildApp(config: Config): App {
  const { db, needsReindex } = openDatabaseWithStatus(config.dbPath);
  const store = new Store(db);
  const search = new SearchIndex(db);
  const sync = new SyncEngine(db, { search });
  const hub = new Hub();
  const ctx: Ctx = { config, db, store, sync, search, hub };

  const projects = new ProjectApi(store, sync, hub, {
    features: FEATURES,
    signupSecret: config.signupSecret,
    // Every project is in this one database, so a code needs no directory: it
    // is looked up where it is stored.
    issueInviteCode: () => newInviteCode(),
    retireInviteCode: () => undefined,
    eraseProject: (spaceId) => {
      db.transaction(() => {
        search.removeSpace(spaceId);
        store.deleteSpace(spaceId);
      });
      search.tidy();
    },
    eraseTraces: (userId) => {
      db.prepare('DELETE FROM archive_imports WHERE created_by = ?').run(userId);
      db.prepare('DELETE FROM shopping_runs WHERE completed_by = ?').run(userId);
      search.tidy();
    },
  });

  // A schema change can force the FTS table to be recreated empty; refill it
  // from the entity tables before the first request arrives.
  if (needsReindex) sync.reindexAll();

  search.tidy();
  const tidying = setInterval(() => search.tidy(), HOUR);

  const fastify = Fastify({
    logger:
      process.env.NODE_ENV === 'test'
        ? false
        : {
            level: process.env.LOG_LEVEL ?? 'info',
            // Which route, and nothing about who asked: the full address of a
            // request holds tokens, invite codes and what people search for.
            serializers: {
              req: (request: FastifyRequest) => ({ method: request.method, route: request.routeOptions?.url }),
            },
          },
    bodyLimit: config.maxImportBytes + 1024 * 1024,
  });

  fastify.register(cors, {
    origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
  });
  fastify.register(websocket);

  /**
   * Treat an empty JSON body as an absent one.
   *
   * Fastify's default JSON parser fails a request that announces
   * `content-type: application/json` and then sends no bytes. That is a
   * perfectly ordinary thing for an HTTP client to do on a DELETE, and it made
   * all three DELETE endpoints answer 400 to our own app. The client no longer
   * sends the header without a body, but the server should not be brittle about
   * it either.
   */
  fastify.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_request, body: string, done) => {
      if (body === '') return done(null, undefined);
      try {
        done(null, JSON.parse(body));
      } catch (error) {
        const failure = error as Error & { statusCode?: number };
        failure.statusCode = 400;
        done(failure, undefined);
      }
    },
  );

  fastify.setErrorHandler((error, request, reply) => {
    if (error instanceof ValidationError) {
      return reply.code(400).send({ error: 'invalid_request', message: error.message });
    }
    if (error instanceof UnsafeUrlError) {
      return reply.code(400).send({ error: 'unsafe_url', message: error.message });
    }
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode && statusCode < 500) {
      const message = error instanceof Error ? error.message : 'Invalid request.';
      return reply.code(statusCode).send({ error: 'invalid_request', message });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send({ error: 'internal_error', message: 'Something went wrong.' });
  });

  // Bearer-token auth for every /api route that isn't how you get a token.
  const signIn = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    // The route it leads to and not the address, which can be written in other
    // ways: "/%61pi/me" is "/api/me" as well.
    const route = request.routeOptions.url ?? request.url;
    if (!route.startsWith('/api') || OPEN_ROUTES.has(`${request.method} ${route}`)) return;
    if (route === '/api/ws') return; // the socket route authenticates itself

    const user = store.authenticate(bearerToken(request.headers.authorization));
    if (!user) return reply.code(UNAUTHORIZED.status).send(UNAUTHORIZED.body);
    request.user = user;
  };
  // Before anything is read from somebody nobody knows, and again once all of it
  // is here: until then, its sender may have been taken out of the project.
  fastify.addHook('onRequest', signIn);
  fastify.addHook('preHandler', signIn);

  registerProjectRoutes(fastify, projects);
  registerCoreRoutes(fastify, ctx, projects);
  registerArchiveRoutes(fastify, ctx);
  registerTripRoutes(fastify, ctx);
  registerShoppingRoutes(fastify, ctx);
  registerCalendarRoutes(fastify, ctx);
  registerAvailabilityRoutes(fastify, ctx);

  return {
    fastify,
    ctx,
    close: async () => {
      clearInterval(tidying);
      hub.closeAll();
      await fastify.close();
      db.close();
    },
  };
}

/** Hand the routes every host has in common to the code they share. */
function registerProjectRoutes(app: FastifyInstance, projects: ProjectApi): void {
  const routes: [method: 'GET' | 'POST' | 'DELETE', url: string][] = [
    ['POST', '/api/spaces'],
    ['POST', '/api/spaces/join'],
    ['POST', '/api/spaces/rename'],
    ['POST', '/api/spaces/rotate-invite'],
    ['GET', '/api/me'],
    ['POST', '/api/me'],
    ['DELETE', '/api/me'],
    ['DELETE', '/api/members/:memberId'],
    ['GET', '/api/sync'],
    ['POST', '/api/sync'],
    ['POST', '/api/presence'],
  ];

  for (const [method, url] of routes) {
    app.route({
      method,
      url,
      handler: async (request, reply) => {
        const [path, query] = request.url.split('?');
        const response = await projects.handle({
          method,
          path: path!,
          query: new URLSearchParams(query),
          body: request.body,
          user: request.user ?? null,
        });
        if (!response) return reply.callNotFound();
        return reply.code(response.status).send(response.body);
      },
    });
  }
}

/**
 * The address this server was reached at.
 *
 * Goes into the button on the invite page, so the app talks to the server the
 * invite came from. A proxy in front says so in the forwarded headers.
 */
function publicUrl(request: FastifyRequest): string {
  const forwarded = (name: string): string | undefined =>
    String(request.headers[name] ?? '').split(',')[0]?.trim() || undefined;
  const protocol = forwarded('x-forwarded-proto') === 'https' ? 'https' : request.protocol;
  const prefix = forwarded('x-forwarded-prefix')?.replace(/\/+$/, '') ?? '';
  return `${protocol}://${forwarded('x-forwarded-host') ?? request.headers.host ?? ''}${prefix}`;
}

function registerCoreRoutes(app: FastifyInstance, ctx: Ctx, projects: ProjectApi): void {
  const { store, search, hub, config } = ctx;

  app.get('/health', async () => ({
    ok: true,
    service: 'ortak',
    connections: hub.connectionCount,
    time: Date.now(),
  }));

  app.get('/', async (_request, reply) => reply.headers(PAGE_HEADERS).send(homePage(config)));

  app.get('/privacy', async (_request, reply) =>
    reply.headers(PAGE_HEADERS).send(
      privacyPage({
        contact: config.contact,
        whereKept: 'On a private server, run by the person named at the end of this page.',
        logs: 'The server notes down what kind of requests it gets and what goes wrong, but not who asked.',
        keepsChats: true,
        backups: 'Backups of the server may hold what was deleted for a while longer.',
      }),
    ),
  );

  app.get<{ Params: { code: string } }>('/j/:code', async (request, reply) => {
    const { status, html } = invitePage({
      code: request.params.code,
      serverUrl: publicUrl(request),
      storeUrl: config.storeUrl,
    });
    return reply.code(status).headers(PAGE_HEADERS).send(html);
  });

  // -------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------

  app.get<{
    Querystring: { q: string; kinds?: string; from?: string; to?: string; limit?: string; offset?: string; order?: string };
  }>('/api/search', async (request) => {
    const { q, kinds, from, to, limit, offset, order } = request.query;
    if (!q?.trim()) return { query: '', total: 0, hits: [] };

    const options = {
      kinds: kinds
        ? (kinds.split(',').filter((k) => (ENTITY_KINDS as readonly string[]).includes(k)) as EntityKind[])
        : undefined,
      from: from ? Number(from) : undefined,
      to: to ? Number(to) : undefined,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
      order: order === 'recent' ? ('recent' as const) : ('relevance' as const),
    };

    return {
      query: q,
      total: search.count(request.user.spaceId, q, options),
      hits: search.search(request.user.spaceId, q, options),
    };
  });

  // -------------------------------------------------------------------------
  // Realtime
  // -------------------------------------------------------------------------

  /**
   * The realtime socket.
   *
   * Authenticates from a query parameter because browser and React Native
   * WebSocket clients cannot set an Authorization header on the handshake.
   *
   * It lives inside its own `register` on purpose. @fastify/websocket works by
   * installing an onRoute hook that rewrites routes carrying `websocket: true`,
   * and an onRoute hook only sees routes declared *after* the plugin has
   * finished loading. Plugin loading is deferred to boot, so a route declared
   * straight onto the root instance — as this one was — is built before the
   * hook exists and stays an ordinary GET: the handshake then answered 500 and
   * every live update in the app silently stopped working. Wrapping it in a
   * register puts it behind the plugin in avvio's boot order.
   */
  app.register(async function realtimeRoutes(scoped) {
    scoped.get<{ Querystring: { token?: string } }>(
      '/api/ws',
      { websocket: true },
      (socket, request) => {
        const user = store.authenticate(request.query.token);
        if (!user) {
          socket.send(JSON.stringify({ type: 'error', error: 'unauthorized' }));
          socket.close();
          return;
        }

        const client = hub.add(socket, user.spaceId, user.id, user.name);
        socket.send(projects.greeting(user));

        socket.on('message', (raw: Buffer | string) => {
          const answer = projects.hear(user, String(raw));
          if (answer) socket.send(answer);
        });

        socket.on('close', () => hub.remove(client));
        socket.on('error', () => hub.remove(client));
      },
    );
  });

  // -------------------------------------------------------------------------
  // Link previews
  // -------------------------------------------------------------------------

  app.post<{ Body: { url: string } }>(
    '/api/links/preview',
    {
      schema: {
        body: {
          type: 'object',
          required: ['url'],
          additionalProperties: false,
          properties: { url: { type: 'string', minLength: 4, maxLength: 4000 } },
        },
      },
    },
    async (request, reply) => {
      if (!config.linkPreviews) {
        return reply.code(503).send({ error: 'disabled', message: 'Link previews are turned off.' });
      }
      try {
        return await fetchLinkPreview(request.body.url);
      } catch (error) {
        if (error instanceof UnsafeUrlError) {
          return reply.code(400).send({ error: 'unsafe_url', message: error.message });
        }
        // A preview is a nicety; a site that is slow or hostile shouldn't stop
        // the link from being saved.
        return {
          url: request.body.url,
          title: null,
          description: null,
          imageUrl: null,
          siteName: null,
          failed: true,
        };
      }
    },
  );

  // -------------------------------------------------------------------------
  // Notes export
  // -------------------------------------------------------------------------

  /**
   * A note as plain text.
   *
   * This is what the macOS script and the iOS Shortcut fetch when copying a note
   * into Apple Notes — see scripts/ and the README. Plain text rather than JSON
   * so a Shortcut can pipe it straight into "Create Note" with no parsing.
   */
  app.get<{ Params: { noteId: string } }>('/api/notes/:noteId.txt', async (request, reply) => {
    const row = ctx.db
      .prepare('SELECT title, body FROM notes WHERE id = ? AND space_id = ? AND deleted = 0')
      .get(request.params.noteId, request.user.spaceId) as
      | { title: string; body: string }
      | undefined;

    if (!row) return reply.code(404).send({ error: 'not_found', message: 'Unknown note' });

    reply.type('text/plain; charset=utf-8');
    return row.title ? `${row.title}\n\n${row.body}` : row.body;
  });
}
