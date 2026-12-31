import { sql } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { beforeEach, expect, test } from 'vitest';
import { testApp, testConfig, testRedis } from '../../testing/harness.ts';
import { addCustomer, plainSubscription, setSetting } from './testing.ts';

const { database } = await testDatabase();
const db = database.unit();
const panel = testApp({
  features: [plainSubscription],
  config: testConfig({ PANEL_TRUSTED_PROXIES: '127.0.0.1' }),
  redis: await testRedis(),
  database,
});
const now = panel.clock.now().getTime() / 1000;
const set = (item: string, value: string): Promise<void> => setSetting(db, item, value);

await addCustomer(db, 7, { contact_method: 1, im_type: 1, money: '12.50', u: 9_007_199_254_740_993n });
await addCustomer(db, 8, { contact_method: 2, im_type: 0 });
await addCustomer(db, 9, { contact_method: 2, im_type: 1 });

beforeEach(async () => {
  await db.deleteFrom('subscribe_log').execute();
  await db.deleteFrom('email_queue').execute();
  await set('enable_rate_limit', '0');
  await set('subscribe_log', '1');
  await set('notify_new_subscribe', '0');
});

/** Fetches with this name of the client program, whose characters are sent as UTF-8. */
const fetchAs = (agent: string | Uint8Array, { id = 7, from = '192.0.2.10' } = {}): Promise<Response> =>
  Promise.resolve(
    panel.app.request(`/sub/token-${id}/plain`, {
      headers: {
        host: 'panel.example.com',
        'x-forwarded-for': from,
        'user-agent': Buffer.from(agent).toString('latin1'),
      },
    }),
  );
const rows = () =>
  db
    .selectFrom('subscribe_log')
    .select(['user_id', 'type', 'request_ip', 'request_time', 'request_user_agent'])
    .orderBy('id')
    .execute();
const mails = () => db.selectFrom('email_queue').selectAll().orderBy('id').execute();
const row = (agent: string, more: Record<string, string> = {}) => ({
  user_id: '7',
  type: 'plain',
  request_ip: '192.0.2.10',
  request_time: now,
  request_user_agent: agent,
  ...more,
});

/** Every table by its content, so that a change where nobody expects one is seen. */
async function contents(): Promise<ReadonlyMap<string, string>> {
  const { rows: tables } = await sql<{ name: string }>`
    SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()`.execute(db);
  const sums = new Map<string, string>();
  for (const { name } of tables) {
    const { rows: found } = await sql<Record<string, unknown>>`CHECKSUM TABLE ${sql.table(name)} EXTENDED`.execute(db);
    sums.set(name, JSON.stringify(found));
  }
  return sums;
}

// the four names of the recordings, which the old panel stores in another form
test.each([
  ['App/1.0 <script>alert(1)</script>', 'App/1.0 &lt;script&gt;alert(1)&lt;/script&gt;'],
  ['App/1.0 <img src=x onerror=alert(1)>', 'App/1.0 &lt;img src=x onerror=alert(1)&gt;'],
  ['App/1.0 <a href="javascript:alert(1)">x</a>', 'App/1.0 &lt;a href="javascript:alert(1)"&gt;x&lt;/a&gt;'],
  ['App/1.0 %3Cscript%3Ealert(1)%3C/script%3E', 'App/1.0 %3Cscript%3Ealert(1)%3C/script%3E'],
])('markup in the name of a program is stored as text: %s', async (sent, stored) => {
  const before = await contents();
  const response = await fetchAs(sent);
  expect([response.status, await response.text()]).toEqual([200, 'https://panel.example.com/sub/token-7\n']);
  expect([...response.headers]).toEqual([
    ['content-disposition', `attachment; filename="SSPanel-UIM"; filename*=UTF-8''SSPanel-UIM`],
    ['content-type', 'text/x-plain'],
    ['profile-update-interval', '6'],
    ['profile-web-page-url', 'https://panel.example.com'],
    ['subscription-userinfo', 'upload=9007199254740993; download=2; total=9007199254740993; expire=1782835199'],
  ]);
  expect(await rows()).toEqual([row(stored)]);
  const after = await contents();
  expect([...after].filter(([table, sum]) => before.get(table) !== sum).map(([table]) => table)).toEqual([
    'subscribe_log',
  ]);
});

test('a name without markup is stored as it came', async () => {
  // one old page writes the text into HTML, where &lt; becomes < as a letter; the other shows it as it is
  const names = ['', 'App/1.0', 'App &lt;b&gt; &amp; "x" \'y\'', '应用/1.0 🚀', 'a'.repeat(1024), '香'.repeat(1024)];
  for (const name of names) expect((await fetchAs(name)).status).toBe(200);
  expect((await rows()).map((stored) => stored.request_user_agent)).toEqual(names);
});

test('a name that does not fit fails and leaves nothing, also when only its markup makes it too long', async () => {
  // 256 times &lt; are 1,024 letters
  expect((await fetchAs('<'.repeat(256))).status).toBe(200);
  expect((await rows()).map((stored) => stored.request_user_agent)).toEqual(['&lt;'.repeat(256)]);
  await db.deleteFrom('subscribe_log').execute();
  for (const name of ['a'.repeat(1025), '<'.repeat(257), `${'a'.repeat(1021)}<`, Uint8Array.of(65, 0xff)]) {
    const response = await fetchAs(name);
    expect([response.status, response.headers.get('content-type')]).toEqual([500, 'text/html; charset=UTF-8']);
  }
  expect(await rows()).toEqual([]);
  // the name is not looked at when nothing is written down
  await set('subscribe_log', '0');
  expect((await fetchAs('a'.repeat(1025))).status).toBe(200);
  expect(await rows()).toEqual([]);
});

test('a new address is told by mail, once', async () => {
  await set('notify_new_subscribe', '1');
  await fetchAs('App');
  await fetchAs('App');
  await fetchAs('App', { from: '192.0.2.1' }); // a part of the one before, which the old panel takes for known
  await fetchAs('App', { from: '192.0.2.20' });
  await fetchAs('App', { id: 8 });
  expect((await mails()).map(({ to_email: to }) => to)).toEqual(['7@example.com', '7@example.com', '8@example.com']);
  expect(await rows()).toEqual([
    row('App'),
    row('App'),
    row('App', { request_ip: '192.0.2.1' }),
    row('App', { request_ip: '192.0.2.20' }),
    row('App', { user_id: '8' }),
  ]);
  const [mail] = await mails();
  expect(mail).toMatchObject({ subject: 'SSPanel-UIM-新订阅通知', template: 'warn.tpl', time: now });
  expect(mail?.array).toMatch(/^\{"user":\{"id":7,"user_name":"Customer 7",.*,"entry_group":0\},"title":"SSPanel/);
  expect(mail?.array).toContain('"u":9007199254740993,"d":2,');
  expect(mail?.array).toContain('"money":12.5,"ref_by":0,');
  expect(mail?.array).toContain('"auto_reset_bandwidth":"0.00"');
  expect(JSON.parse(mail?.array ?? '')).toMatchObject({
    text: '你的账号于 2026-01-31 20:00:00 通过 192.0.2.10 地址订阅了新的节点',
  });
});

test('a notice that cannot be sent fails and leaves nothing', async () => {
  await set('notify_new_subscribe', '1');
  expect((await fetchAs('App', { id: 9 })).status).toBe(500);
  // halfway: the mail is taken back when the row cannot be written
  await sql`ALTER TABLE subscribe_log ADD CONSTRAINT never CHECK (user_id > 100)`.execute(db);
  expect((await fetchAs('App')).status).toBe(500);
  await sql`ALTER TABLE subscribe_log DROP CONSTRAINT never`.execute(db);
  expect([await mails(), await rows()]).toEqual([[], []]);
});
