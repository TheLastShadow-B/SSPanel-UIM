import { sql } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { watched } from '../../testing/database.ts';
import { testApp, testConfig, testRedis } from '../../testing/harness.ts';
import { addCustomer, plainSubscription, setSetting } from './testing.ts';

const { database } = await testDatabase();
const db = database.unit();
/** What goes wrong when the database has answered, such as `Select subscribe_log`, and what the error says more. */
let broken: string | undefined;
let detail = '';
const asked: string[] = [];
const answered = (what: string): void => {
  if (what === broken) throw new Error(`broken: ${what}${detail}`);
};
const panel = testApp({
  features: [plainSubscription],
  config: testConfig({ PANEL_TRUSTED_PROXIES: '127.0.0.1' }),
  redis: await testRedis(),
  database: watched(database, { sent: (what) => void asked.push(what), answered }),
});
const now = panel.clock.now().getTime() / 1000;
const set = (item: string, value: string): Promise<void> => setSetting(db, item, value);

await addCustomer(db, 7, { contact_method: 1, im_type: 1, money: '12.50', u: 9_007_199_254_740_993n });
await addCustomer(db, 8, { contact_method: 2, im_type: 0 });
await addCustomer(db, 9, { contact_method: 2, im_type: 1 });
await addCustomer(db, 10, { contact_method: 2, im_type: 4, email: '' });
const most = 2n ** 64n - 1n;
await addCustomer(db, 11, {
  u: most,
  d: 2n ** 63n,
  transfer_today: 2n ** 63n - 1n,
  transfer_total: most,
  transfer_enable: most,
  ref_by: most,
});

beforeEach(async () => {
  broken = undefined;
  detail = '';
  await db.deleteFrom('subscribe_log').execute();
  await db.deleteFrom('email_queue').execute();
  await set('enable_rate_limit', '0');
  await set('subscribe_log', '1');
  await set('notify_new_subscribe', '0');
});

/** Fetches with this name of the client program, whose characters are sent as UTF-8, or without any. */
const fetchAs = (agent: string | Uint8Array | undefined, { id = 7, from = '192.0.2.10' } = {}): Promise<Response> =>
  Promise.resolve(
    panel.app.request(`/sub/token-${id}/plain`, {
      headers: {
        host: 'panel.example.com',
        'x-forwarded-for': from,
        ...(agent !== undefined && { 'user-agent': Buffer.from(agent).toString('latin1') }),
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
  // the sign that some programs put in front of a text belongs to it as well
  names.push('\uFEFFApp/1.0');
  for (const name of names) expect((await fetchAs(name)).status).toBe(200);
  expect((await fetchAs(undefined)).status).toBe(200);
  expect((await rows()).map((stored) => stored.request_user_agent)).toEqual([...names, '']);
});

test('a name is as long as it has characters, whatever they are', async () => {
  // each of these is two units in JavaScript, and one character in the column
  expect((await fetchAs('🐰'.repeat(1024))).status).toBe(200);
  expect((await fetchAs('🐰'.repeat(1025))).status).toBe(500);
  expect((await rows()).map((stored) => stored.request_user_agent)).toEqual(['🐰'.repeat(1024)]);
});

test('a name that does not fit fails and leaves nothing, also when only its markup makes it too long', async () => {
  // 256 times &lt; are 1,024 letters
  expect((await fetchAs('<'.repeat(256))).status).toBe(200);
  expect((await rows()).map((stored) => stored.request_user_agent)).toEqual(['&lt;'.repeat(256)]);
  await db.deleteFrom('subscribe_log').execute();
  asked.length = 0;
  for (const name of ['a'.repeat(1025), '<'.repeat(257), `${'a'.repeat(1021)}<`, Uint8Array.of(65, 0xff)]) {
    const response = await fetchAs(name);
    expect([response.status, response.headers.get('content-type')]).toEqual([500, 'text/html; charset=UTF-8']);
  }
  expect(await rows()).toEqual([]);
  // the database is not even asked to take it: there are some that would cut it and say nothing
  expect(asked).not.toContain('Insert subscribe_log');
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
  // wants messages and has named no messenger, so mail is what is left, and nobody has to hear of it
  expect(await loggedWhile(() => fetchAs('App', { id: 8 }))).toEqual([]);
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
  expect(mail?.array).toContain(
    '"u":9007199254740993,"d":2,"transfer_today":0,"transfer_total":0,"transfer_enable":9007199254740993,',
  );
  expect(mail?.array).toContain('"money":12.5,"ref_by":0,');
  expect(mail?.array).toContain('"auto_reset_bandwidth":"0.00"');
  expect(JSON.parse(mail?.array ?? '')).toMatchObject({
    text: '你的账号于 2026-01-31 20:00:00 通过 192.0.2.10 地址订阅了新的节点',
  });
});

const line = z.record(z.string(), z.unknown());
/** What the panel writes into its log while something is done. 40 is a warning, and 50 an error. */
async function loggedWhile(work: () => Promise<unknown>): Promise<readonly Record<string, unknown>[]> {
  const before = panel.logged().length;
  await work();
  const lines = panel.logged().slice(before).trim().split('\n');
  return lines.map((text) => line.parse(JSON.parse(text))).filter(({ msg }) => msg !== 'request');
}
const file = (id: number): string => `https://panel.example.com/sub/token-${id}\n`;

test('without a row in the settings nothing is written down, nobody is told, and the panel has its first name', async () => {
  const forget = (item: string) => db.deleteFrom('config').where('item', '=', item).execute();
  await set('notify_new_subscribe', '1');
  await forget('subscribe_log');
  await fetchAs('App');
  expect([await rows(), await mails()]).toEqual([[], []]);
  await set('subscribe_log', '1');
  await forget('notify_new_subscribe');
  await fetchAs('App');
  expect([await rows(), await mails()]).toEqual([[row('App')], []]);
  await set('notify_new_subscribe', '1');
  await forget('app_name');
  await fetchAs('App', { from: '192.0.2.20' });
  expect((await mails()).map(({ subject }) => subject)).toEqual(['SSPanel-UIM-新订阅通知']);
});

test('who wants to be told by messenger is told by mail until there is one', async () => {
  await set('notify_new_subscribe', '1');
  const lines = await loggedWhile(async () => {
    for (let i = 0; i < 2; i++) expect(await (await fetchAs('App', { id: 9 })).text()).toBe(file(9));
  });
  expect(await rows()).toEqual([row('App', { user_id: '9' }), row('App', { user_id: '9' })]);
  const [mail, ...more] = await mails();
  expect(more).toEqual([]);
  expect(mail).toMatchObject({ to_email: '9@example.com', subject: 'SSPanel-UIM-新订阅通知', template: 'warn.tpl' });
  expect(mail?.array).toMatch(/^\{"user":\{"id":9,.*"im_type":1,.*"contact_method":2,.*\},"title":"SSPanel/);
  expect(lines.map(({ level, msg }) => [level, msg])).toEqual([
    [40, 'a customer wants notices by messenger, and there is none yet: this one goes out by mail'],
  ]);
  expect(JSON.stringify(lines)).not.toMatch(/token-9|9@example|Customer 9|passwd-9|192\.0\.2/);
});

test('who wants to be told by messenger and has no address for mail is not told, and gets the file', async () => {
  await set('notify_new_subscribe', '1');
  const lines = await loggedWhile(async () => {
    expect(await (await fetchAs('App', { id: 10 })).text()).toBe(file(10));
  });
  expect([await mails(), await rows()]).toEqual([[], [row('App', { user_id: '10' })]]);
  expect(lines.map(({ level, msg }) => [level, msg])).toEqual([
    [40, 'a customer wants notices by messenger, and there is none yet, nor an address for mail: this one is lost'],
  ]);
});

test('numbers that PHP cannot hold stand in the mail as the old panel wrote them', async () => {
  await set('notify_new_subscribe', '1');
  expect(await (await fetchAs('App', { id: 11 })).text()).toBe(file(11));
  expect(await rows()).toEqual([row('App', { user_id: '11' })]);
  const [mail] = await mails();
  // PHP reads them as text, except ref_by, which the model makes a number and cuts to the largest
  expect(mail?.array).toContain(
    '"u":"18446744073709551615","d":"9223372036854775808","transfer_today":9223372036854775807,' +
      '"transfer_total":"18446744073709551615","transfer_enable":"18446744073709551615","port":10011,',
  );
  expect(mail?.array).toContain('"ref_by":9223372036854775807,');
});

test.each([
  ['whether the address is new cannot be found out', 'Select subscribe_log'],
  ['the customer cannot be read', 'Select user'],
  ['the mail cannot be written', 'Insert email_queue'],
])('a notice costs nobody the subscription when %s', async (_, what) => {
  await set('notify_new_subscribe', '1');
  broken = what;
  const lines = await loggedWhile(async () => {
    expect(await (await fetchAs('App')).text()).toBe(file(7));
  });
  expect(await rows()).toEqual([row('App')]);
  expect(lines).toEqual([
    expect.objectContaining({
      level: 50,
      msg: 'the notice about a new address failed',
      error: expect.objectContaining({ message: `broken: ${what}` }) as unknown,
    }),
  ]);
});

test('the log hides what an error of the notice repeats of the customer', async () => {
  await set('notify_new_subscribe', '1');
  broken = 'Insert email_queue';
  detail = ' for token-7, passwd-7, 00000000-0000-4000-8000-000000000007 at 192.0.2.10 with SecretApp/1.0';
  const lines = await loggedWhile(async () => {
    expect(await (await fetchAs('SecretApp/1.0')).text()).toBe(file(7));
  });
  expect(lines).toMatchObject([
    { error: { message: `broken: ${broken} for [hidden], [hidden], [hidden] at [hidden] with [hidden]` } },
  ]);
});

test('a notice that the database refuses costs nobody the subscription', async () => {
  await set('notify_new_subscribe', '1');
  // the subject has room for 255 characters
  await set('app_name', 'x'.repeat(255));
  const lines = await loggedWhile(async () => {
    expect(await (await fetchAs('App')).text()).toBe(file(7));
    // the address is known from now on
    expect(await (await fetchAs('App')).text()).toBe(file(7));
  });
  await set('app_name', 'SSPanel-UIM');
  expect([await mails(), await rows()]).toEqual([[], [row('App'), row('App')]]);
  expect(lines).toHaveLength(1);
  expect(JSON.stringify(lines)).toContain('ER_DATA_TOO_LONG');
  expect(JSON.stringify(lines)).not.toMatch(/token-7|7@example|Customer 7|passwd-7|192\.0\.2/);
});

test('without its row in the log nobody gets a subscription, and no mail goes out', async () => {
  await sql`ALTER TABLE subscribe_log ADD CONSTRAINT never CHECK (user_id > 100)`.execute(db);
  for (const notify of ['0', '1']) {
    await set('notify_new_subscribe', notify);
    for (const id of [7, 9]) expect((await fetchAs('App', { id })).status).toBe(500);
  }
  await sql`ALTER TABLE subscribe_log DROP CONSTRAINT never`.execute(db);
  expect([await mails(), await rows()]).toEqual([[], []]);
});
