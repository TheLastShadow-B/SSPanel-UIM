import { afterEach, expect, test } from 'vitest';
import { callers, during, example, rawExample } from '../testing/example.ts';
import { testApp, testConfig } from '../testing/harness.ts';
import { describeFailure } from './failure.ts';

afterEach(() => {
  during.create = () => undefined;
});

/** Recognisable and made up: every one of them is `made-up-<where>`. */
const secret = (where: string): string => `made-up-${where}`;

const headers = {
  authorization: `Bearer ${secret('key')}`,
  cookie: `login=${secret('cookie')}; other=${secret('cookie-two')}`,
  'x-csrf-token': secret('csrf'),
  'idempotency-key': secret('idempotency'),
  'x-request-id': secret('request-id'),
  'x-forwarded-for': secret('forwarded'),
  'x-anything': secret('header'),
  [secret('header-name')]: 'x',
  'user-agent': secret('agent'),
  referer: `https://panel.example.com/${secret('referer')}`,
  origin: `https://${secret('origin')}.example.com`,
  'content-type': 'application/json',
};
const query = `?key=${secret('query')}&${secret('query-name')}=1&password=${secret('query%2Dencoded')}`;
const body = JSON.stringify({ name: secret('name'), [secret('field')]: { password: secret('password') } });

test('no secret that a request can carry reaches the log', async () => {
  const { app, logged } = testApp({ features: [example, rawExample], callers });
  // the handler that fails repeats all it was given, as the message of a database error can
  during.create = (given) => {
    throw new Error(`Duplicate entry '${JSON.stringify(given)}'`, { cause: new Error(secret('name')) });
  };
  const statuses = new Set<number>();
  const send = async (method: string, path: string, more: Record<string, string> = {}, text = body): Promise<void> => {
    const init = { method, headers: { ...headers, ...more }, ...(method === 'POST' && { body: text }) };
    statuses.add((await app.request(path + query, init)).status);
  };
  const things = '/api/v1/admin/things';
  const editor = { authorization: 'Bearer editor' };
  await send('GET', things);
  await send('GET', things, { ...editor });
  await send('GET', things, { authorization: 'Bearer reader', 'x-csrf-token': 'x' });
  await send('POST', things, editor);
  await send('POST', things, editor, `{"name": ${secret('broken')}`);
  await send('POST', things, editor, 'x'.repeat(300) + secret('large'));
  await send('POST', things, { ...editor, 'content-type': secret('type') });
  await send('POST', things, { authorization: 'Bearer reader' });
  await send('POST', things, { authorization: secret('no-scheme') });
  await send('PUT', things);
  await send('DELETE', `${things}/${secret('parameter')}`, editor);
  await send('GET', `/${secret('path')}/${secret('path-two')}`);
  await send('GET', '/mod_mu/bytes');
  await send('POST', '/mod_mu/broken', {}, secret('raw'));
  await send('GET', `/mod_mu/${secret('raw-path')}`);
  // the one that reaches the handler which fails
  const without = new Headers({ ...headers, ...editor });
  without.delete('idempotency-key');
  const init = { method: 'POST', headers: without, body: JSON.stringify({ name: secret('name') }) };
  statuses.add((await app.request(things + query, init)).status);

  expect([...statuses].sort()).toEqual([200, 299, 401, 403, 404, 405, 413, 415, 422, 500, 400].sort());
  expect(logged()).toContain('Duplicate entry');
  expect(logged()).not.toContain('made-up');
});

test('one line for each request, with these fields and no others', async () => {
  const { app, logged } = testApp({
    features: [example],
    callers,
    config: testConfig({ PANEL_TRUSTED_PROXIES: '192.0.2.1' }),
  });
  const response = await app.request('/api/v1/admin/things?key=x', {
    headers: { ...headers, authorization: 'Bearer reader' },
  });
  const line: unknown = JSON.parse(logged());
  expect(line).toEqual({
    level: 30,
    time: '2026-01-31T12:00:00.000Z',
    requestId: response.headers.get('x-request-id'),
    method: 'GET',
    route: '/api/v1/admin/things',
    status: 200,
    ms: 0,
    msg: 'request',
  });
});

test('the secrets of the installation are kept out of an error as well', async () => {
  const config = testConfig();
  const { app, logged } = testApp({ features: [example], callers, config });
  during.create = () => {
    throw new Error(`Access denied: ${config.database.password}, ${config.key}, ${config.nodeApi.key ?? ''}`);
  };
  const init = {
    method: 'POST',
    body: '{"name":"x"}',
    headers: { authorization: 'Bearer editor', 'content-type': 'application/json' },
  };
  expect((await app.request('/api/v1/admin/things', init)).status).toBe(500);
  expect(logged()).toContain('Access denied: [hidden], [hidden], [hidden]');
});

test('a thrown value that is no error, and a chain of causes without an end', () => {
  expect(describeFailure('text with hidden-value', ['hidden-value'])).toMatchObject({ message: 'text with [hidden]' });
  const endless = new Error('round');
  endless.cause = endless;
  expect(describeFailure(endless, []).cause?.cause?.cause?.message).toBe('round');
});
