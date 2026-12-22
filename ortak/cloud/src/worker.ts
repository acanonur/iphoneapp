/**
 * The front door.
 *
 * Serves the few web pages, and finds out which project a request is for. All
 * the work is done by the project itself; see project.ts.
 */

import { normaliseInviteCode } from '../../shared/src/invite.js';
import { PAGE_HEADERS, homePage, invitePage } from '../../server/src/pages.js';
import { privacyPage } from '../../server/src/privacy.js';
import {
  NO_SUCH_INVITE,
  UNAUTHORIZED,
  attemptIn,
  bearerToken,
  property,
  signupRefused,
  type ApiResponse,
} from '../../server/src/projectApi.js';
import type { Env } from './env.js';
import { NO_SUCH_ROUTE, answer, isCall, readJson, respond } from './http.js';
import { neighbourhood } from './neighbourhood.js';

export { Invite } from './invite.js';
export { Project } from './project.js';

const TOO_MANY_TRIES: ApiResponse = {
  status: 429,
  body: { error: 'too_many', message: 'That was a lot of tries in a row. Wait a minute, then try again.' },
};
const NOT_NOW: ApiResponse = {
  status: 503,
  body: { error: 'unavailable', message: 'That did not work just now. Try again in a moment.' },
};

/** The regions a project can be tied to, as the privacy policy puts them. */
const REGIONS: Record<string, string> = { eu: 'in the European Union', us: 'in the United States' };

export default {
  async fetch(request, env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch (error) {
      // Most likely the project is just being moved, or the day's allowance has
      // been used up. Phones keep what they could not send, and try again.
      console.error('Could not answer:', error);
      return answer(NOT_NOW);
    }
  },
} satisfies ExportedHandler<Env>;

async function handle(request: Request, env: Env): Promise<Response> {
  const { pathname, searchParams, origin } = new URL(request.url);
  const route = `${request.method === 'HEAD' ? 'GET' : request.method} ${pathname}`;

  switch (route) {
    case 'GET /':
      return page(homePage({ contact: contact(env), storeUrl: env.STORE_URL }));
    case 'GET /privacy':
      return page(privacy(env));
    case 'GET /health':
      return answer({ status: 200, body: { ok: true, service: 'ortak', time: Date.now() } });
    case 'POST /api/spaces':
      return (await isRushing(request, env)) ? answer(TOO_MANY_TRIES) : start(request, env);
    case 'POST /api/spaces/join':
      return (await isRushing(request, env)) ? answer(TOO_MANY_TRIES) : join(request, env);
  }

  const invite = /^GET \/j\/([^/]+)$/.exec(route)?.[1];
  if (invite) {
    const { html, status } = invitePage({ code: invite, serverUrl: origin, storeUrl: env.STORE_URL });
    return page(html, status);
  }
  if (!pathname.startsWith('/api/')) return answer(NO_SUCH_ROUTE);

  // A token begins with the id of its project. The rest of it is checked there.
  const token = isCall(request) ? searchParams.get('token') : bearerToken(request.headers.get('authorization'));
  const project = existingProject(env, token?.split('.')[0] ?? '');
  return project ? project.fetch(request) : answer(UNAUTHORIZED);
}

function start(request: Request, env: Env): Promise<Response> {
  return respond(async () => {
    const body = await readJson(request);
    // A phone that tries again because it never got an answer has to end up at
    // the same project. Otherwise the first one would be left with nobody who
    // knows of it, and so nobody who can delete it.
    const attempt = attemptIn(body);
    const projects = env.REGION ? env.PROJECTS.jurisdiction(env.REGION) : env.PROJECTS;
    const project = projects.get(attempt ? projects.idFromName(attempt) : projects.newUniqueId());
    return project.fetch(request.url, { method: 'POST', body: JSON.stringify(body) });
  });
}

/** Null for an id that was never given out, so that made-up ones stop here. */
function existingProject(env: Env, id: string): DurableObjectStub | null {
  try {
    return env.PROJECTS.get(env.PROJECTS.idFromString(id));
  } catch {
    return null;
  }
}

function join(request: Request, env: Env): Promise<Response> {
  return respond(async () => {
    const body = await readJson(request);
    const refused = signupRefused(body, env.SIGNUP_SECRET || null);
    if (refused) return refused;

    const code = normaliseInviteCode(String(property(body, 'inviteCode')));
    const id = code && (await env.INVITES.getByName(code).project());
    const project = id && existingProject(env, id);
    if (!project) return NO_SUCH_INVITE;
    return project.fetch(request.url, { method: 'POST', body: JSON.stringify(body) });
  });
}

/** Whether this is one more new project, or one more code, than anybody has use for. */
async function isRushing(request: Request, env: Env): Promise<boolean> {
  const key = neighbourhood(request.headers.get('cf-connecting-ip') ?? '');
  const { success } = await env.NEWCOMERS.limit({ key });
  return !success;
}

const page = (html: string, status = 200): Response => new Response(html, { status, headers: PAGE_HEADERS });

const contact = (env: Env) => ({ name: env.CONTACT_NAME || null, email: env.CONTACT_EMAIL || null });

function privacy(env: Env): string {
  const region = REGIONS[env.REGION ?? ''];
  return privacyPage({
    contact: contact(env),
    whereKept: `On servers ${region ? `${region} ` : ''}that Cloudflare, Inc. runs for us. Its contract allows it to use what is kept there only to provide this service. It is encrypted on the way there and on the disks. On that way it passes the part of Cloudflare’s network that is closest to you, which can be in another country. For that case the contract includes the standard data protection clauses of the European Union.`,
    logs: 'There is no list of who asked for what. Only when something goes wrong is a technical note about it kept, for seven days at most, so that it can be put right.',
    keepsChats: false,
    backups:
      'Cloudflare keeps a history of the last 30 days, so that a project can be repaired after an accident. What was deleted is gone from it after that.',
  });
}
