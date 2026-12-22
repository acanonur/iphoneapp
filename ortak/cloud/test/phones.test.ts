import { afterAll, beforeAll, describe, vi } from 'vitest';
import { phonesContract } from '../../server/test/phonesContract.js';
import { service, somewhere } from './service.js';

const server = service();
let url = '';

beforeAll(async () => {
  url = (await server.listen()).url.origin;
  const { fetch } = globalThis;
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), 'cf-connecting-ip': somewhere() } }),
  );
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await server.close();
});

describe('two phones and the hosted service', () => {
  phonesContract({ url: () => url });
});
