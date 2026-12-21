import { afterEach, beforeEach, describe } from 'vitest';
import type { AddressInfo } from 'node:net';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { phonesContract } from './phonesContract.js';

let app: App;
let url = '';

beforeEach(async () => {
  app = buildApp(loadConfig({ DB_PATH: ':memory:', LINK_PREVIEWS: 'false' } as never));
  await app.fastify.listen({ port: 0, host: '127.0.0.1' });
  url = `http://127.0.0.1:${(app.fastify.server.address() as AddressInfo).port}`;
});
afterEach(() => app.close());

describe('two phones and the Node server', () => {
  phonesContract({ url: () => url });
});
