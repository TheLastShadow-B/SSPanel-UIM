import { openDatabase, sql } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { testApp, testConfig, testRedis } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

const { database, options } = await testDatabase();
const redis = await testRedis();
const dead = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
afterAll(() => dead.close());

const config = testConfig({ PANEL_NODE_KEY: 'the-node-key-of-the-tests' });
const db = database.unit();
// 20:00 in Shanghai on 31 January 2026
const panel = testApp({ features: [nodeApi], config, redis, database });
const now = panel.clock.now().getTime() / 1000;

const set = (item: string, value: string): Promise<unknown> =>
  db.updateTable('config').set({ value }).where('item', '=', item).execute();

interface Person {
  readonly class?: number;
  readonly class_expire?: string;
  readonly node_group?: number;
  readonly is_admin?: number;
  readonly is_banned?: number;
  readonly u?: bigint;
  readonly d?: bigint;
  readonly transfer_enable?: bigint;
  readonly node_speedlimit?: number;
  readonly node_iplimit?: number;
}
const person = (id: number, more: Person = {}) => ({
  id: BigInt(id),
  email: `${id}@example.com`,
  pass: 'p',
  passwd: `passwd-${id}`,
  uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  api_token: `token-${id}`,
  method: 'aes-128-gcm',
  port: 10_000 + id,
  class: 1,
  class_expire: '2026-01-31 20:00:01',
  transfer_enable: 100n,
  ...more,
});
const people = (...rows: ReturnType<typeof person>[]): Promise<unknown> => db.insertInto('user').values(rows).execute();
const node = (sort: number, more: Record<string, string | number | bigint> = {}): Promise<unknown> =>
  db
    .insertInto('node')
    .values({ id: 1n, name: 'one', password: 'one', sort, ...more })
    .execute();
const seen = (user: number, ip: string, secondsAgo = 30): Promise<unknown> =>
  db
    .insertInto('online_log')
    .values({ user_id: BigInt(user), ip, node_id: 5, first_time: 1, last_time: now - secondsAgo })
    .execute();

beforeEach(async () => {
  for (const table of ['user', 'node', 'online_log'] as const) await db.deleteFrom(table).execute();
  await set('keep_connect', '0');
  await set('iplimit_ignore_ips', '[]');
  panel.realTime.advance(60_000);
});

const send = (id = '1', headers: Record<string, string> = {}, on = panel): Promise<Response> =>
  Promise.resolve(
    on.app.request(`/mod_mu/users?key=the-node-key-of-the-tests&node_id=${id}`, {
      headers: { host: 'panel.example.com', ...headers },
    }),
  );
const answer = z.object({
  ret: z.literal(1),
  data: z.array(z.object({ id: z.int(), node_speedlimit: z.int(), passwd: z.string().optional() })),
});
const list = async () => answer.parse(await (await send()).json()).data;
const ids = async (): Promise<number[]> => (await list()).map(({ id }) => id);
const heartbeat = async (): Promise<number | undefined> =>
  (await db.selectFrom('node').select('node_heartbeat').executeTakeFirst())?.node_heartbeat;

test('a node serves its class and its group until they expire, and administrators always', async () => {
  await node(11, { node_class: 2, node_group: 3 });
  const right = { class: 2, node_group: 3 };
  await people(
    person(9, right),
    person(1, { ...right, class: 3 }),
    person(2, { ...right, class: 1 }),
    person(3, { ...right, node_group: 0 }),
    person(4, { ...right, class_expire: '2026-01-31 20:00:00' }),
    person(5, { ...right, is_banned: 1 }),
    person(6, { class: 0, class_expire: '2000-01-01 00:00:00', is_banned: 1, is_admin: 1 }),
    person(7, right),
  );
  expect(await ids()).toEqual([1, 6, 7, 9]);
  await db.updateTable('node').set({ node_group: 0 }).execute();
  expect(await ids()).toEqual([1, 3, 6, 7, 9]);
});

test('without traffic a customer is left out, or slowed down when the settings say so', async () => {
  const largest = 2n ** 63n - 1n;
  await node(11);
  await people(
    person(1, { u: 50n, d: 49n, node_speedlimit: 30 }),
    person(2, { u: 50n, d: 50n, node_speedlimit: 30 }),
    person(3, { u: largest, d: 1n, transfer_enable: largest }),
    person(4, { u: largest - 1n, transfer_enable: largest }),
  );
  expect(await ids()).toEqual([1, 4]);
  await set('keep_connect', '1');
  expect((await list()).map(({ node_speedlimit: speed }) => speed)).toEqual([30, 1, 1, 0]);
});

test('with more devices than allowed in the last 90 seconds a customer is left out', async () => {
  await node(11);
  await people(...[1, 2, 3, 4, 5].map((id) => person(id, { node_iplimit: id === 5 ? 0 : 1 })));
  await seen(1, '239.1.1.1');
  await seen(1, '239.1.1.2');
  await seen(2, '239.1.1.1');
  await seen(2, '239.1.2.1', 89);
  await seen(3, '239.1.1.1');
  await seen(3, '239.1.2.1', 90);
  await seen(4, '239.1.1.1');
  await seen(4, '239.9.9.9');
  await seen(5, '239.1.1.1');
  await seen(5, '239.1.2.1');
  expect(await ids()).toEqual([1, 3, 5]);
  await set('iplimit_ignore_ips', '["239.9.9.9"]');
  expect(await ids()).toEqual([1, 3, 4, 5]);
});

test.each([
  [0, '"method":"aes-128-gcm","port":10007,"passwd":"passwd-7"'],
  [2, '"passwd":"passwd-7","uuid":"00000000-0000-4000-8000-000000000007"'],
  [11, '"uuid":"00000000-0000-4000-8000-000000000007"'],
  [12, '"uuid":"00000000-0000-4000-8000-000000000007"'],
  [14, '"uuid":"00000000-0000-4000-8000-000000000007"'],
  [15, '"passwd":"passwd-7"'],
  [99, '"method":"aes-128-gcm","port":10007,"passwd":"passwd-7"'],
])('a node of the kind %i hears no more about a customer than it needs', async (sort, told) => {
  await node(sort);
  await people(person(7));
  expect(await (await send()).text()).toBe(`{"ret":1,"data":[{"id":7,"node_speedlimit":0,${told}}]}`);
});

test('Shadowsocks 2022: a wrong method fails only when it is needed', async () => {
  await node(1, { custom_config: '{"method":7}' });
  expect(await (await send()).text()).toBe('{"ret":1,"data":[]}');
  await people(person(7));
  expect((await send()).status).toBe(500);
  expect(await heartbeat()).toBe(now);
  // one that is not of this kind leaves everybody out
  await db.updateTable('node').set({ custom_config: '{"method":"aes-128-gcm"}' }).execute();
  expect(await ids()).toEqual([]);
  // and where none is named the usual one counts
  for (const settings of ['{}', '["method"]', '{"method":null}', '7', 'null']) {
    await db.updateTable('node').set({ custom_config: settings }).execute();
    expect([settings, (await list()).map(({ passwd = '' }) => atob(passwd).length)]).toEqual([settings, [16]]);
  }
});

test('a node that is hidden, or unknown, is told so and leaves no sign of life', async () => {
  await node(11, { type: 0, node_heartbeat: 5 });
  expect(await (await send()).text()).toBe('{"ret":0,"msg":"Node is not enabled."}');
  for (const id of ['2', '', '1.5', '%00']) {
    expect([id, await (await send(id)).text()]).toEqual([id, '{"ret":0,"msg":"Node not found."}']);
  }
  expect(await heartbeat()).toBe(5);
});

test('a node over its bandwidth is alive, and gets nobody', async () => {
  await node(11, { node_bandwidth: 2n ** 60n, node_bandwidth_limit: 2n ** 60n });
  await people(person(7));
  expect(await (await send()).text()).toBe('{"ret":0,"msg":"Node out of bandwidth."}');
  expect(await heartbeat()).toBe(now);
  await db
    .updateTable('node')
    .set({ node_bandwidth: 2n ** 60n - 1n })
    .execute();
  expect(await ids()).toEqual([7]);
});

test('what a node has already is not sent again, and it is alive all the same', async () => {
  await node(11);
  await people(person(7, { class_expire: '2026-01-31 20:00:02' }));
  const etag = (await send()).headers.get('etag') ?? '';
  panel.clock.advance(1000);
  const again = await send('1', { 'if-none-match': etag });
  expect([again.status, [...again.headers], await again.text()]).toEqual([304, [], '']);
  expect(await heartbeat()).toBe(now + 1);
  // the customer has expired a second later
  panel.clock.advance(1000);
  expect((await send('1', { 'if-none-match': etag })).status).toBe(200);
  panel.clock.advance(-2000);
});

test('a node that asks many times at the same moment gets the same answer each time', async () => {
  await node(11, { node_heartbeat: 5 });
  await people(...Array.from({ length: 200 }, (_, id) => person(id + 1)));
  const answers = await Promise.all(
    Array.from({ length: 20 }, async () => {
      const response = await send();
      return [response.status, response.headers.get('etag'), await response.text()].join(' ');
    }),
  );
  expect(new Set(answers).size).toBe(1);
  expect(answers[0]).toMatch(/^200 W\/"[0-9a-f]{16}" \{"ret":1,/);
  expect(await heartbeat()).toBe(now);
});

test('a database that is away, or fails halfway, gives the page for a failure, and the panel goes on afterwards', async () => {
  await node(11);
  await people(person(7));
  const alone = testApp({ features: [nodeApi], config, redis, database: dead });
  for (const path of ['nodes/1/info', 'nodes/1/tcp-probe', 'users', 'func/detect_rules']) {
    const response = await alone.app.request(`/mod_mu/${path}?key=the-node-key-of-the-tests&node_id=1`, {
      headers: { host: 'panel.example.com' },
    });
    expect([path, response.status, response.headers.get('etag')]).toEqual([path, 500, null]);
    expect(await response.text()).toMatch(/^<!DOCTYPE html>/i);
  }

  await sql`RENAME TABLE online_log TO away`.execute(db);
  const failed = await send();
  expect([failed.status, failed.headers.get('etag')]).toEqual([500, null]);
  await sql`RENAME TABLE away TO online_log`.execute(db);
  expect(await ids()).toEqual([7]);
  for (const lines of [alone.logged(), panel.logged()]) expect(lines).not.toContain('the-node-key');
});
