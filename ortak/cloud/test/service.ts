/** The service as it will be deployed, running in Cloudflare's own runtime on this machine. */

import { randomInt } from 'node:crypto';
import { createTestHarness } from 'wrangler';
import type { HostUnderTest } from '../../server/test/projectContract.js';

type Service = ReturnType<typeof createTestHarness>;

const root = new URL('..', import.meta.url).pathname;

/** `settings` go on top of the ones in wrangler.jsonc. */
export function service(settings: Record<string, string> = {}): Service {
  const vars = {
    // Regions only exist on Cloudflare's own network.
    REGION: '',
    // Or the tests would find whoever is in this machine's .env.
    CONTACT_NAME: '',
    CONTACT_EMAIL: '',
    ...settings,
  };
  return createTestHarness({ root, workers: [{ configPath: 'wrangler.jsonc', vars }] });
}

/** Somebody somewhere on the internet. Everyone in one place would soon be told to slow down. */
export const somewhere = (): string => Array.from({ length: 4 }, () => randomInt(1, 255)).join('.');

export function host(server: Service, from: () => string = somewhere): HostUnderTest {
  return {
    async request(method, path, { token, body } = {}) {
      const response = await server.fetch(path, {
        method,
        headers: {
          'cf-connecting-ip': from(),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      const isJson = response.headers.get('content-type')?.includes('json');
      return { status: response.status, text, body: isJson ? JSON.parse(text) : null };
    },
  };
}
