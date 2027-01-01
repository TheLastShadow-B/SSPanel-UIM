import { openDatabase } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { withoutSetting } from '../../testing/database.ts';
import { baseUrl, testApp, testConfig, testRedis, type TestApp } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

const { database, options } = await testDatabase();
const redis = await testRedis();
const dead = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
afterAll(() => dead.close());

const key = 'the-node-key-of-the-tests';
const config = testConfig({ PANEL_NODE_KEY: key, PANEL_TRUSTED_PROXIES: '127.0.0.1' });
const db = database.unit();

const set = (item: string, value: string): Promise<unknown> =>
  db.updateTable('config').set({ value }).where('item', '=', item).execute();
const usual = { enable_rate_limit: '1', rate_limit_webapi_ip: '120', rate_limit_webapi: '1200', check_node_ip: '1' };

let panel: TestApp;
beforeEach(async () => {
  for (const [item, value] of Object.entries(usual)) await set(item, value);
  await redis.eval(`for _, key in ipairs(redis.call('KEYS', KEYS[1] .. '*')) do redis.call('DEL', key) end`, 1, '');
  panel = testApp({ features: [nodeApi], config, redis, database });
});

interface Ask {
  readonly path?: string;
  readonly from?: string;
  readonly host?: string;
  readonly method?: string;
  readonly on?: TestApp;
}
const send = (query: string, ask: Ask = {}): Promise<Response> => {
  const { path = '/mod_mu/func/ping', from = '127.0.0.1', host = 'panel.example.com', method = 'GET' } = ask;
  const headers = { host, 'x-forwarded-for': from };
  return Promise.resolve((ask.on ?? panel).app.request(path + query, { method, headers }));
};
const status = async (query: string, ask?: Ask): Promise<number> => (await send(query, ask)).status;
const statuses = async (count: number, query: string, ask?: Ask): Promise<number[]> => {
  const found: number[] = [];
  for (let i = 0; i < count; i++) found.push(await status(query, ask));
  return found;
};
const right = `?key=${key}`;

test('the key, the host and the switch decide, and nobody hears which of them was wrong', async () => {
  const answer = await send(right);
  expect([answer.status, await answer.text()]).toEqual([200, String.raw`{"ret":1,"msg":"Pong? Pong!"}`]);
  const off = testApp({ features: [nodeApi], config: testConfig({ PANEL_NODE_API: 'false' }), redis, database });
  for (const [query, ask] of [
    ['', {}],
    ['?key=', {}],
    ['?key=wrong', {}],
    [`?key=${key}x`, {}],
    [`?key=${key.toUpperCase()}`, {}],
    [`${right}&key=wrong`, {}],
    [right, { host: 'other.example.com' }],
    [right, { host: 'PANEL.example.com' }],
    [right, { host: 'panel.example.com:443' }],
    ['?key=the%20node%20key%20of%20the%20tests', { on: off }],
  ] as const) {
    const refused = await send(query, ask);
    expect([query, refused.status, await refused.text()]).toEqual([query, 401, '{"ret":0,"msg":"Invalid request."}']);
    expect([...refused.headers]).toEqual([['content-type', 'application/json']]);
  }
});

test('a panel at an address with a port is called by that', async () => {
  const local = testConfig({ PANEL_NODE_KEY: key, PANEL_NODE_API_URL: 'http://localhost:3000' });
  const on = testApp({ features: [nodeApi], config: local, redis, database });
  expect(await status(right, { on, host: 'localhost:3000' })).toBe(200);
  expect(await status(right, { on, host: 'localhost' })).toBe(401);
  expect(await status(right, { on, host: new URL(baseUrl).host })).toBe(401);
});

test('only the machine itself and the nodes may ask, the hidden ones too', async () => {
  await db
    .insertInto('node')
    .values([
      { name: 'one', ipv4: '192.0.2.10', ipv6: '2001:db8::10', password: 'one' },
      { name: 'hidden', type: 0, ipv4: '192.0.2.51', password: 'hidden' },
    ])
    .execute();
  const known = ['::1', '192.0.2.10', '2001:db8::10', '2001:0db8:0:0:0:0:0:10', '192.0.2.51'];
  for (const from of known) expect([from, await status(right, { from })]).toEqual([from, 200]);
  for (const from of ['192.0.2.99', '2001:db8::99', '127.0.0.2']) {
    const refused = await send(right, { from });
    expect([from, refused.status, await refused.text()]).toEqual([from, 401, '{"ret":0,"msg":"Invalid request IP."}']);
  }
  await set('check_node_ip', '0');
  expect(await status(right, { from: '192.0.2.99' })).toBe(200);
});

test('the machine itself may ask, however its address is written, and also when there is no node', async () => {
  await db.deleteFrom('node').execute();
  for (const from of ['127.0.0.1', '::1', '0:0:0:0:0:0:0:1']) {
    expect([from, await status(right, { from })]).toEqual([from, 200]);
  }
  expect(await status(right, { from: '192.0.2.99' })).toBe(401);
});

test('behind a web server the address that it added counts, not what the sender wrote before it', async () => {
  await db.insertInto('node').values({ name: 'three', ipv4: '192.0.2.30', password: 'three' }).execute();
  for (const claimed of ['127.0.0.1', '::1', '192.0.2.30', 'unknown', '']) {
    const from = `${claimed}, 192.0.2.99`;
    const refused = await send(right, { from });
    expect([from, refused.status, await refused.text()]).toEqual([from, 401, '{"ret":0,"msg":"Invalid request IP."}']);
  }
  expect(await status(right, { from: '192.0.2.99, 192.0.2.30' })).toBe(200);
  // and so does its limit, whoever the sender claims to be
  await set('rate_limit_webapi_ip', '2');
  const claims = ['203.0.113.1', '203.0.113.2', '203.0.113.3'];
  const found: number[] = [];
  for (const claimed of claims) found.push(await status(right, { from: `${claimed}, 192.0.2.30` }));
  expect(found).toEqual([200, 401, 401]);
});

test('when the row of a setting is missing, addresses are checked and requests are counted', async () => {
  await withoutSetting(db, 'check_node_ip', async () => {
    expect(await status(right, { from: '192.0.2.99' })).toBe(401);
  });
  await set('rate_limit_webapi_ip', '1');
  await withoutSetting(db, 'enable_rate_limit', async () => {
    expect(await statuses(2, right)).toEqual([200, 401]);
  });
});

test('an address may ask so often in a real minute, whatever the key is', async () => {
  await set('rate_limit_webapi_ip', '3');
  expect(await statuses(2, '')).toEqual([401, 401]); // not counted
  expect(await statuses(2, '?key=wrong')).toEqual([401, 401]);
  expect(await status(right, { method: 'HEAD' })).toBe(200);
  expect(await statuses(2, right)).toEqual([401, 401]);
  expect(await status(right, { from: '::1' })).toBe(200);
  // the panel's own clock has nothing to do with it
  panel.clock.advance(3_600_000);
  panel.realTime.advance(59_999);
  expect(await status(right)).toBe(401);
  panel.realTime.advance(1);
  expect(await statuses(4, right)).toEqual([200, 200, 200, 401]);
});

test('a key is counted over all addresses, and a wrong one never at the cost of the right one', async () => {
  await set('rate_limit_webapi', '2');
  const other = { from: '::1' };
  expect(await statuses(5, '?key=wrong')).toEqual([401, 401, 401, 401, 401]);
  expect(await status(right)).toBe(200);
  // the right key with a wrong host counts for the key
  expect(await status(right, { host: 'other.example.com' })).toBe(401);
  expect(await status(right, other)).toBe(401);
  panel.realTime.advance(60_000);
  expect(await status(right, other)).toBe(200);
});

test('what the limit of the address refuses is not counted for the key', async () => {
  await set('rate_limit_webapi_ip', '1');
  await set('rate_limit_webapi', '2');
  expect(await statuses(5, right)).toEqual([200, 401, 401, 401, 401]);
  expect(await status(right, { from: '::1' })).toBe(200);
});

test('a key that is a list counts for the address and then fails, or is simply wrong when nothing is counted', async () => {
  await set('rate_limit_webapi_ip', '2');
  expect(await statuses(3, `?key[]=${key}`)).toEqual([500, 500, 401]);
  await set('enable_rate_limit', '0');
  expect(await status(`?key[]=${key}`)).toBe(401);
  expect(await statuses(3, right)).toEqual([200, 200, 200]);
});

test('without Redis a request with a key fails, unless nothing is counted', async () => {
  const on = testApp({ features: [nodeApi], config, database });
  expect(await status('', { on })).toBe(401);
  const failed = await send(right, { on });
  expect([failed.status, failed.headers.get('content-type')]).toEqual([500, 'text/html; charset=UTF-8']);
  await set('enable_rate_limit', '0');
  expect(await status(right, { on })).toBe(200);
});

test('without the database, or with a limit that is none, a request with a key fails; the log holds no key', async () => {
  const on = testApp({ features: [nodeApi], config, redis, database: dead });
  expect(await status('', { on })).toBe(401);
  expect(await status(right, { on })).toBe(500);
  expect(await status('?key=a-wrong-key', { on })).toBe(500);
  expect(on.logged()).toContain('ECONNREFUSED');
  await set('rate_limit_webapi_ip', '0');
  expect(await status(right)).toBe(500);
  expect(panel.logged()).toContain('the setting rate_limit_webapi_ip must be a whole number');
  for (const lines of [on.logged(), panel.logged()]) expect(lines).not.toMatch(/the-node-key|a-wrong-key/);
});

test('a setting with an odd value does not stop the nodes, and the log names it without the value', async () => {
  await set('rate_limit_webapi_ip', 'as many as they like');
  await set('rate_limit_webapi', '1.5');
  // every text but 0 and an empty one is yes
  await set('check_node_ip', 'true');
  expect(await statuses(121, right)).toEqual([...Array.from({ length: 120 }, () => 200), 401]);
  expect(await status(right, { from: '192.0.2.200' })).toBe(401);
  for (const setting of ['rate_limit_webapi_ip', 'rate_limit_webapi']) {
    expect(panel.logged()).toContain(`"setting":"${setting}"`);
  }
  expect(panel.logged()).not.toMatch(/as many|1\.5/);
});
