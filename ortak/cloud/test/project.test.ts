import { afterAll, beforeAll, describe } from 'vitest';
import { projectContract } from '../../server/test/projectContract.js';
import { host, service } from './service.js';

const server = service();
beforeAll(async () => void (await server.listen()));
afterAll(() => server.close());

describe('the hosted service', () => {
  projectContract(host(server));
});
