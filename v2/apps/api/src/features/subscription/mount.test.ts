import { openDatabase, sql } from '@panel/db';
import { relayTo, testDatabase } from '@panel/db/testing';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { watched } from '../../testing/database.ts';
import { testApp, testConfig, testRedis, type TestApp } from '../../testing/harness.ts';
import { addCustomer, addNode, plainSubscription, setSetting } from './testing.ts';

const { database, options } = await testDatabase();
const redis = await testRedis();
const dead = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
afterAll(() => dead.close());

const db = database.unit();
const config = testConfig({
  PANEL_SUB_URL: 'https://sub.example.com:8443',
  PANEL_TRUSTED_PROXIES: '127.0.0.1',
});
const features = [plainSubscription];

const set = (item: string, value: string): Promise<void> => setSetting(db, item, value);
const usual = {
  subscribe_enabled: '1',
  enable_rate_limit: '0',
  rate_limit_sub_ip: '10',
  rate_limit_sub: '10',
  app_name: 'SSPanel-UIM',
  subscribe_log: '0',
};

await addCustomer(db, 7);
await addCustomer(db, 8, { is_banned: 1 });
await addCustomer(db, 9);
await db.insertInto('link').values({ token: 'token-of-nobody', userid: 99n }).execute();
await addNode(db, 'One');

let panel: TestApp;
beforeEach(async () => {
  for (const [item, value] of Object.entries(usual)) await set(item, value);
  await redis.eval(`for _, key in ipairs(redis.call('KEYS', KEYS[1] .. '*')) do redis.call('DEL', key) end`, 1, '');
  panel = testApp({ features, config, redis, database });
});

interface Ask {
  readonly from?: string;
  readonly host?: string | undefined;
  readonly method?: string;
  readonly on?: TestApp;
}
const send = (path: string, ask: Ask = {}): Promise<Response> => {
  const { from = '192.0.2.10', host = 'sub.example.com:8443', method = 'GET' } = ask;
  const headers = { host, 'x-forwarded-for': from };
  return Promise.resolve((ask.on ?? panel).app.request(path, { method, headers }));
};
const right = '/sub/token-7/plain';
const content = 'https://sub.example.com:8443/sub/token-7\nOne node.example.com\n';
const refusal = String.raw`200 application/json {"ret":0,"msg":"\u8ba2\u9605\u94fe\u63a5\u65e0\u6548"}`;

/** The whole answer in one line: status, type and content. */
const answer = async (path: string, ask?: Ask): Promise<string> => {
  const response = await send(path, ask);
  return `${response.status} ${response.headers.get('content-type') ?? ''} ${await response.text()}`;
};
/** yes, no, or the status of a page. */
const got = async (path: string, ask?: Ask): Promise<string> => {
  const found = await answer(path, ask);
  if (found.endsWith(content)) return 'yes';
  return found === refusal ? 'no' : found.slice(0, 3);
};
const times = async (count: number, path: string, ask?: Ask): Promise<string> => {
  const found: string[] = [];
  for (let i = 0; i < count; i++) found.push(await got(path, ask));
  return found.join(' ');
};

test('a customer gets the nodes, and everything that the app shows around them', async () => {
  await set('app_name', '咖啡 (1)\'s "best"');
  const response = await send(right);
  expect([response.status, await response.text()]).toEqual([200, content]);
  const name = Buffer.from('咖啡 (1)\'s "best"').toString('latin1');
  expect([...response.headers]).toEqual([
    [
      'content-disposition',
      `attachment; filename="${name}"; filename*=UTF-8''%E5%92%96%E5%95%A1%20%281%29%27s%20%22best%22`,
    ],
    ['content-type', 'text/x-plain'],
    ['profile-update-interval', '6'],
    ['profile-web-page-url', 'https://panel.example.com'],
    // the end of the plan is a time in Shanghai
    ['subscription-userinfo', 'upload=1; download=2; total=9007199254740993; expire=1782835199'],
  ]);
});

test('nobody can tell why a subscription is refused', async () => {
  for (const [path, ask] of [
    ['/sub/token-8/plain', {}], // banned
    ['/sub/token-10/plain', {}], // of nobody
    ['/sub/token-of-nobody/plain', {}], // of a customer who is gone
    ['/sub/token-7/clash', {}], // a format that is not there
    ['/sub/token-7/PLAIN', {}],
    ['/sub/token-7/pl%FFain', {}],
    ['/sub/token-7%FF/plain', {}],
    ['/sub/%/plain', {}],
    [right, { host: 'panel.example.com' }],
    [right, { host: 'sub.example.com' }],
    [right, { host: 'SUB.example.com:8443' }],
  ] as const) {
    expect([path, await answer(path, ask)]).toEqual([path, refusal]);
  }
  await set('subscribe_enabled', '0');
  expect(await answer(right)).toBe(refusal);
  expect(panel.logged()).not.toMatch(/token-\d/);
});

test('an address is read as the old panel did: decoded, taken apart, and each part decoded once more', async () => {
  for (const path of [
    '/sub/TOKEN-7/plain',
    '/sub/token%2D7/pl%61in',
    '/sub/token%252D7/pl%2561in',
    '/%73ub/token-7/plain',
    '/sub/token-7/plain?anything=1',
  ]) {
    expect([path, await got(path)]).toEqual([path, 'yes']);
  }
  for (const path of ['/sub', '/sub/', '/sub/token-7', '/sub/token-7/', '/sub/token-7/plain/', '/sub//plain']) {
    expect([path, await got(path)]).toEqual([path, '404']);
    expect([path, await got(path, { method: 'POST' })]).toEqual([path, '404']);
  }
  // an encoded / is one, and so is one that is encoded twice, but it does not divide the address any more
  expect(await got('/sub/token-7%2Fplain')).toBe('yes');
  expect(await got('/sub/token-7%252Fplain')).toBe('404');
  for (const path of ['/SUB/token-7/plain', '/Sub/token-7/plain', '/SUB']) {
    expect([path, await got(path)]).toEqual([path, '404']);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    expect([method, await got(right, { method })]).toEqual([method, '405']);
  }
  await set('app_name', '咖啡厅');
  expect(await answer('/sub/x')).toContain('<title>404 - 咖啡厅</title>');
});

// what the old panel takes away before it looks for the token
test.each([
  'token-7%3Cscript%3Ealert(1)',
  'token-7%3Cscript%3E',
  'token-7%3Cb%3E',
  'tok%3Cscript%3Een-7',
  'token-7%3Cimg%20src=x%20onerror=alert(1)%3E',
  'token-7javascript:',
  '%3Cscript%3E',
])('a token with markup in it is looked for as it was sent: %s', async (token) => {
  await set('subscribe_log', '1');
  const response = await send(`/sub/${token}/plain`);
  expect(response.status).toBe(200);
  expect([...response.headers]).toEqual([['content-type', 'application/json']]);
  expect(await response.text()).toBe(String.raw`{"ret":0,"msg":"\u8ba2\u9605\u94fe\u63a5\u65e0\u6548"}`);
  expect(await db.selectFrom('subscribe_log').select('id').execute()).toEqual([]);
});

test('a token is counted as it is looked for', async () => {
  await set('enable_rate_limit', '1');
  await set('rate_limit_sub', '1');
  expect(await times(2, right)).toBe('yes no');
  // the database does not tell these from the one above, and the limit does
  expect(await times(2, '/sub/TOKEN-7/plain')).toBe('yes no');
  // the same text in another way of writing it
  expect(await got('/sub/token%252D7/plain')).toBe('no');
  // a wrong one, and one that is no text, are counted too, each for itself
  for (const path of ['/sub/token-10/plain', '/sub/%FF/plain', '/sub/%FE/plain']) await send(path);
  const counted = await redis.eval("return #redis.call('KEYS', KEYS[1] .. '*')", 1, 'limit:subscription-token:');
  expect(counted).toBe(5);
});

test('an address may ask so often in a real minute, and HEAD counts like GET', async () => {
  await set('enable_rate_limit', '1');
  await set('rate_limit_sub_ip', '3');
  // what is refused before anything is looked for is not counted
  await send('/sub/token-7/nothing');
  await send(right, { host: 'other.example.com' });
  await send(right, { method: 'POST' });
  await send('/sub/token-7');
  for (let i = 0; i < 3; i++) await send(right, { method: 'HEAD' });
  expect(await got(right)).toBe('no');
  expect(await got(right, { from: '192.0.2.11' })).toBe('yes');
  // refused requests make it no longer, and the panel's own clock has nothing to do with it
  panel.clock.advance(3_600_000);
  panel.realTime.advance(30_000);
  expect(await times(3, right)).toBe('no no no');
  panel.realTime.advance(29_999);
  expect(await got(right)).toBe('no');
  panel.realTime.advance(1);
  expect(await times(4, right)).toBe('yes yes yes no');
});

test('what the limit of the token refuses counts for the address, and not the other way round', async () => {
  await set('enable_rate_limit', '1');
  await set('rate_limit_sub_ip', '3');
  await set('rate_limit_sub', '1');
  expect(await times(3, right)).toBe('yes no no');
  expect(await got('/sub/token-9/plain')).toBe('no');
  // the address refused it, so it is still free
  expect(await answer('/sub/token-9/plain', { from: '192.0.2.11' })).toContain('/sub/token-9\n');
});

test.each(['rate_limit_sub', 'rate_limit_sub_ip'])(
  'a limit of 0 in %s is a failure, as in the old panel',
  async (name) => {
    await set(name, '0');
    expect(await got(right)).toBe('yes');
    await set('enable_rate_limit', '1');
    expect(await got(right)).toBe('500');
    // and still nothing for those who are refused before
    expect(await got('/sub/token-7/nothing')).toBe('no');
    expect(panel.logged()).toContain(`the setting ${name} must be a whole number`);
  },
);

test('the operator can write a profile, and one that is broken fails without being shown', async () => {
  const path = '/sub/token-7/with-profile';
  expect(await answer(path)).toContain('"mixed-port":7890');
  await db
    .insertInto('app_profile')
    .values({
      format: 'clash',
      config: '{"b":1.0,"a":{},"7":[]}',
      group_indexes: '[0,"x"]',
      group_config: '{"secret":"canary"}',
    })
    .execute();
  // JSON of PHP has no fraction for 1.0, and both kinds of nothing are []
  expect(await answer(path)).toBe('200 text/x-profile [{"b":1,"a":[],"7":[]},[0,"x"],{"secret":"canary"}]');
  for (const part of [{ config: '7' }, { group_indexes: '[null]' }, { group_config: '"canary"' }]) {
    await db.updateTable('app_profile').set(part).execute();
    expect([part, await got(path)]).toEqual([part, '500']);
  }
  expect(panel.logged()).toContain('the profile clash: config must be');
  expect(panel.logged()).not.toContain('canary');
  await db.deleteFrom('app_profile').execute();
  expect(await got(right)).toBe('yes');
});

test('without the database everything fails, and without Redis what has to be counted', async () => {
  const page = /^500 text\/html; charset=UTF-8 <!doctype html>/;
  const alone = testApp({ features, config, redis, database: dead });
  for (const path of [right, '/sub/token-8/plain', '/sub/token-7/nothing', '/sub/token-7']) {
    expect(await answer(path, { on: alone })).toMatch(page);
  }
  const uncounted = testApp({ features, config, database });
  expect(await got(right, { on: uncounted })).toBe('yes');
  await set('enable_rate_limit', '1');
  expect(await answer(right, { on: uncounted })).toMatch(page);
  expect(await got('/sub/token-7/nothing', { on: uncounted })).toBe('no');

  await sql`RENAME TABLE node TO away`.execute(db);
  expect(await answer(right)).toMatch(page);
  await sql`RENAME TABLE away TO node`.execute(db);
  expect(await got(right)).toBe('yes');
  for (const lines of [alone.logged(), uncounted.logged(), panel.logged()]) expect(lines).not.toMatch(/token-\d/);
});

test('two files whose questions get no answer hold up the others until the limit, and no longer', async () => {
  const relay = await relayTo(options.server);
  const between = openDatabase({ ...options, server: relay.address });
  let answered = 0;
  const count = (): void => {
    answered++;
  };
  const watching = watched(between, { answered: count });
  const on = testApp({ features, config, redis, database: watching });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    relay.silenceAt('from `node`', 2);
    const lost = [got(right, { on }), got(right, { on })];
    await expect.poll(() => relay.silent).toBe(2);
    // both turns are taken, and the third app waits for one once the settings and its customer are known
    const waited: string[] = [];
    const third = got(right, { on }).then((found) => waited.push(found));
    await expect.poll(() => answered).toBe(3 * 2);
    await vi.advanceTimersByTimeAsync(19_000);
    expect(waited).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await Promise.all(lost)).toEqual(['500', '500']);
    await third;
    expect(waited).toEqual(['yes']);
  } finally {
    vi.useRealTimers();
    await between.close();
    await relay.close();
  }
});
