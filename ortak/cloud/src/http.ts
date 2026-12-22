/** Requests in, answers out. */

import { ValidationError } from '../../server/src/entities.js';
import type { ApiResponse } from '../../server/src/projectApi.js';

/** Names, codes and the like. */
const SMALL = 10_000;

export const NO_SUCH_ROUTE: ApiResponse = {
  status: 404,
  body: { error: 'not_found', message: 'There is nothing here.' },
};

export function answer({ status, body }: ApiResponse): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

/** Do the work, and say so properly when the request made no sense. */
export async function respond(work: () => Promise<ApiResponse | Response>): Promise<Response> {
  try {
    const result = await work();
    return result instanceof Response ? result : answer(result);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return answer({ status: 400, body: { error: 'invalid_request', message: error.message } });
  }
}

/** Whether this asks for a line that stays open, instead of an answer. */
export function isCall(request: Request): boolean {
  return new URL(request.url).pathname === '/api/ws' && request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}

/** The JSON that came with a request, or undefined when nothing did. */
export async function readJson(request: Request, maxBytes = SMALL): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.byteLength;
    if (size > maxBytes) throw new ValidationError('That is more than fits into one request.');
    parts.push(part);
  }
  if (size === 0) return undefined;

  try {
    return JSON.parse(await new Blob(parts).text());
  } catch {
    throw new ValidationError('That is not JSON.');
  }
}
