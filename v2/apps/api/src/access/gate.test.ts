import { expect, test, vi } from 'vitest';
import { callers, customer, example, operator } from '../testing/example.ts';
import { baseUrl, testApp, testConfig } from '../testing/harness.ts';
import { problemOf } from '../testing/visitor.ts';
import { csrfToken } from './forgery.ts';
import { browserOf, type Authenticate } from './principal.ts';

const things = '/api/v1/admin/things';
const create = (cookie: string, token?: string): RequestInit => ({
  method: 'POST',
  body: '{"name":"x"}',
  headers: {
    'content-type': 'application/json',
    origin: baseUrl,
    cookie,
    ...(token !== undefined && { 'x-csrf-token': token }),
  },
});

test('a login that names no session cannot change anything, whatever token comes with it', async () => {
  const { id, grants, customer: account } = operator;
  const nameless = { id, grants, ...(account && { customer: account }) };
  const { app } = testApp({ features: [example], callers: { ...callers, nameless } });
  expect((await app.request(things, { headers: { cookie: 'login=nameless' } })).status).toBe(200);
  const { key } = testConfig();
  for (const token of [undefined, '', csrfToken(key, ''), csrfToken(key, 'undefined'), csrfToken(key, 'login one')]) {
    const answer = await problemOf(await app.request(things, create('login=nameless', token)));
    expect([token, answer]).toEqual([token, '403 invalid_csrf_token']);
  }
});

test('nobody is looked up for a request that shows neither a key nor a cookie', async () => {
  const authenticate = vi.fn<Authenticate>(() => Promise.resolve(operator));
  const { app } = testApp({ features: [example], authenticate });
  for (const headers of [{}, { cookie: '' }, { authorization: 'Basic YTpi' }]) {
    expect([headers, await problemOf(await app.request(things, { headers }))]).toEqual([headers, '401 not_signed_in']);
  }
  expect(authenticate).not.toHaveBeenCalled();
  expect((await app.request(things, { headers: { cookie: 'a=1' } })).status).toBe(200);
  expect(authenticate).toHaveBeenCalledTimes(1);
});

test('whoever is banned is kept out as a customer and as an operator, whatever they were granted', async () => {
  const banned = { ...operator, banned: true };
  const { app } = testApp({ features: [example], callers: { banned, customer } });
  for (const path of [things, '/api/v1/me/thing']) {
    const answer = await problemOf(await app.request(path, { headers: { cookie: 'login=banned' } }));
    expect([path, answer]).toEqual([path, '403 account_banned']);
  }
  expect((await app.request('/api/v1/me/thing', { headers: { cookie: 'login=customer' } })).status).toBe(200);
});

test('a browser that gives itself no name has an empty one', () => {
  expect(browserOf(new Headers())).toBe('');
  expect(browserOf(new Headers({ 'user-agent': 'Made-up Browser 1.0' }))).toBe('Made-up Browser 1.0');
});
