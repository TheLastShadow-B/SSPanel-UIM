import { expect, test } from 'vitest';
import { bearerKey, isForPrograms } from './forgery.ts';
import { callers, example } from '../testing/example.ts';
import { testApp } from '../testing/harness.ts';
import { problemOf } from '../testing/visitor.ts';

const { app } = testApp({ features: [example], callers });
const things = '/api/v1/admin/things';

test('looking changes nothing, so another website may make the browser do it', async () => {
  const headers = { cookie: 'login=operator', 'sec-fetch-site': 'cross-site' };
  const ask = async (method: string) => (await app.request(things, { method, headers })).status;
  // the address has no OPTIONS, and says so like to everybody else
  expect([await ask('GET'), await ask('HEAD'), await ask('OPTIONS')]).toEqual([200, 200, 405]);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    expect([method, await problemOf(await app.request(things, { method, headers }))]).toEqual([
      method,
      '403 cross_site_request',
    ]);
  }
});

test('the addresses for programs are these four and what lies below them', () => {
  for (const path of ['/mod_mu', '/sub', '/payment/notify', '/callback']) {
    expect([path, isForPrograms(path), isForPrograms(`${path}/x`), isForPrograms(`${path}/`)]).toEqual([
      path,
      true,
      true,
      true,
    ]);
    expect([path, isForPrograms(`${path}x`), isForPrograms(`/x${path}`)]).toEqual([path, false, false]);
  }
  expect(isForPrograms('/')).toBe(false);
});

test('a key is what stands behind Bearer, and nothing else in that header is one', () => {
  const keyIn = (authorization?: string) =>
    bearerKey(new Headers(authorization === undefined ? {} : { authorization }));
  for (const text of ['Bearer a key', 'bearer a key', 'BEARER   a key'])
    expect([text, keyIn(text)]).toEqual([text, 'a key']);
  // a browser sends Basic by itself, with a name that anybody can have put into the address
  for (const text of [undefined, '', 'Bearer', 'Bearera', 'Basic Bearer a', 'xBearer a']) {
    expect([text, keyIn(text)]).toEqual([text, undefined]);
  }
});
