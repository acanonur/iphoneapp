import { expect, it, onTestFinished } from 'vitest';
import { neighbourhood } from '../src/neighbourhood.js';
import { host, service } from './service.js';

async function serviceWith(settings: Record<string, string>) {
  const server = service(settings);
  onTestFinished(() => server.close());
  await server.listen();
  return host(server);
}

it('can be kept for one app', async () => {
  const { request } = await serviceWith({ SIGNUP_SECRET: 'ours' });
  const names = { spaceName: 'Home', userName: 'Ada' };

  const refused = await request('POST', '/api/spaces', { body: names });
  expect([refused.status, refused.body.error]).toEqual([403, 'forbidden']);
  const { status, body } = await request('POST', '/api/spaces', { body: { ...names, signupSecret: 'ours' } });
  expect(status).toBe(201);

  const join = (extra: object) =>
    request('POST', '/api/spaces/join', { body: { inviteCode: body.space.inviteCode, userName: 'Deniz', ...extra } });
  expect((await join({})).status).toBe(403);
  expect((await join({ signupSecret: 'ours' })).status).toBe(201);
});

it('sends people to the store once the app is in it', async () => {
  const { request } = await serviceWith({ STORE_URL: 'https://apps.example.com/mandalina' });
  for (const path of ['/', '/j/ABCD-EFGH']) {
    expect((await request('GET', path)).text).toContain('href="https://apps.example.com/mandalina"');
  }
});

it('knows what counts as one place on the internet', () => {
  expect(neighbourhood('203.0.113.7')).toBe('203.0.113.7');
  expect(neighbourhood('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
  expect(neighbourhood('2001:db8:1:2::9')).toBe('2001:db8:1:2');
  expect(neighbourhood('2001:db8::9')).toBe('2001:db8:0:0');
  expect(neighbourhood('::1')).toBe('0:0:0:0');
  expect(neighbourhood('::ffff:203.0.113.7')).toBe('::ffff:203.0.113.7');
  expect(neighbourhood('')).toBe('');
});
