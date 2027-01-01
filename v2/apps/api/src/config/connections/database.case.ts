import { createServer, type Server, type Socket } from 'node:net';
import { once } from 'node:events';
import { DatabaseError, openDatabase, sql, transaction, type Database, type Unit } from '@panel/db';
import { relayTo } from '@panel/db/testing';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { addCustomer, setSetting } from '../../features/subscription/testing.ts';
import { now, start, timed } from './program.ts';
import { byHost, configOf, fillDatabase, hosts, look, panelUser, sockets } from './servers.ts';

const redis = { PANEL_REDIS_HOST: hosts.redis };
/** One server to write to and one to read from. */
const split = { PANEL_DB_READ_HOSTS: hosts.reader };
const unknownHost = 'nowhere.invalid';

const atEnd: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const work of atEnd.splice(0).reverse()) await work();
});

/** The way of the program: from the environment to an open database. */
function open(environment: Readonly<Record<string, string>>): Database {
  const database = openDatabase(configOf(environment).database);
  atEnd.push(() => database.close());
  return database;
}

/** The name of the panel as this unit reads it, which is the name of the server that answered. */
const serverOf = async (db: Unit): Promise<string | null> =>
  (await db.selectFrom('config').select('value').where('item', '=', 'app_name').executeTakeFirstOrThrow()).value;

/** What the connection says about itself. */
async function about(db: Unit, what: string): Promise<string> {
  const { rows } = await sql<{ it: string | number }>`SELECT ${sql.raw(what)} AS it`.execute(db);
  return String(rows[0]?.it);
}

/** A server that takes every connection and never says a word, at the port that all database servers have. */
async function silentServer(address: string): Promise<Server> {
  const taken = new Set<Socket>();
  const server = createServer((socket) => {
    taken.add(socket.on('error', () => undefined));
  });
  server.listen(3306, address);
  await once(server, 'listening');
  atEnd.push(async () => {
    for (const socket of taken) socket.destroy();
    server.close();
    await once(server, 'close');
  });
  return server;
}

/** A customer who may ask for the subscription as often as the cases do. */
async function addOneWhoAsks(db: Unit): Promise<void> {
  await addCustomer(db, 7);
  await setSetting(db, 'subscribe_log', '0');
  await setSetting(db, 'enable_rate_limit', '0');
}

beforeAll(async () => {
  await Promise.all([hosts.writer, hosts.reader].map((host) => fillDatabase(host)));
  for (const host of [hosts.writer, hosts.reader]) await addOneWhoAsks(open({ PANEL_DB_HOST: host }).unit());
});

test('by host and port, with the name of the database, the user and the password', async () => {
  const { server } = configOf({}).database;
  const relay = await relayTo(server);
  atEnd.push(relay.close);
  // the relay has a port of its own, so the usual one would not get there
  const db = open({ PANEL_DB_HOST: relay.address.host, PANEL_DB_PORT: String(relay.address.port) }).unit();
  expect(await serverOf(db)).toBe(hosts.writer);
  expect(relay.opened).toBe(1);
  expect(await about(db, 'DATABASE()')).toBe('panel');
  expect(await about(db, 'CURRENT_USER()')).toBe('panel@%');
});

test('by socket, and the host is then not used', async () => {
  const db = open({ PANEL_DB_SOCKET: sockets.database, PANEL_DB_HOST: unknownHost }).unit();
  expect(await serverOf(db)).toBe(hosts.writer);
  // the server calls only those so who came through its socket
  expect(await about(db, 'USER()')).toBe('panel@localhost');
});

test('the program starts with a socket too, and its health answer says that the database is there', async () => {
  // an empty value counts as not given
  const panel = start({ ...byHost, PANEL_DB_HOST: '', ...redis, PANEL_DB_SOCKET: sockets.database });
  expect(JSON.parse((await panel.ask('/api/v1/health')).body)).toEqual({
    data: { up: true, database: true, redis: true },
  });
});

test('separate servers: what may be old is read from the one for reading', async () => {
  const database = open(split);
  expect(await serverOf(database.unit())).toBe(hosts.reader);
  expect(await serverOf(database.unit({ newest: true }))).toBe(hosts.writer);
});

test('separate servers: a write goes to the one for writing, and so does what the same request reads afterwards', async () => {
  const db = open(split).unit();
  expect(await serverOf(db)).toBe(hosts.reader);
  await setSetting(db, 'a_write', 'x');
  expect(await serverOf(db)).toBe(hosts.writer);
  const count = "SELECT COUNT(*) FROM config WHERE item = 'a_write'";
  expect([await look(hosts.writer, count), await look(hosts.reader, count)]).toEqual(['1', '0']);
});

test('separate servers: everything inside a transaction goes to the one for writing', async () => {
  const seen = await transaction(open(split).unit(), async (trx) => {
    const before = await serverOf(trx);
    await trx.insertInto('config').values({ item: 'in_a_transaction', value: 'x' }).execute();
    return [before, await serverOf(trx)];
  });
  expect(seen).toEqual([hosts.writer, hosts.writer]);
  const count = "SELECT COUNT(*) FROM config WHERE item = 'in_a_transaction'";
  expect([await look(hosts.writer, count), await look(hosts.reader, count)]).toEqual(['1', '0']);
});

test('separate servers: several for reading take turns, and a socket is not used', async () => {
  const two = { PANEL_DB_READ_HOSTS: `${hosts.reader}, ${hosts.writer}`, PANEL_DB_SOCKET: '/nothing/here.sock' };
  const database = open(two);
  const seen: unknown[] = [];
  for (let i = 0; i < 4; i++) seen.push(await serverOf(database.unit()));
  expect(seen).toEqual([hosts.reader, hosts.writer, hosts.reader, hosts.writer]);
  await setSetting(database.unit(), 'not_by_socket', 'x');
  expect(await look(hosts.writer, "SELECT COUNT(*) FROM config WHERE item = 'not_by_socket'")).toBe('1');
});

/** Asks for a subscription several times. Returns the servers that were read from, and the longest time it took. */
async function subscriptions(panel: ReturnType<typeof start>): Promise<{ servers: unknown[]; longest: number }> {
  const servers = new Set<unknown>();
  let longest = 0;
  for (let i = 0; i < 6; i++) {
    const { status, headers, ms } = await panel.ask('/sub/token-7/clash');
    expect(status).toBe(200);
    servers.add(/filename="([^"]+)"/.exec(String(headers['content-disposition']))?.[1]);
    longest = Math.max(longest, ms);
  }
  return { servers: [...servers], longest };
}
const health = async (panel: ReturnType<typeof start>): Promise<unknown> =>
  JSON.parse((await panel.ask('/api/v1/health')).body);

test('separate servers: one for reading that is away does not stop the panel', async () => {
  // nothing listens at the first one
  const panel = start({ ...byHost, ...redis, PANEL_DB_READ_HOSTS: `127.0.0.9,${hosts.reader}` });
  expect((await subscriptions(panel)).servers).toEqual([hosts.reader]);
  expect(await health(panel)).toMatchObject({ data: { database: true } });
  expect(panel.output()).toMatch(/"level":40,.*"code":"ECONNREFUSED","msg":"server 1 of PANEL_DB_READ_HOSTS/);
});

test('separate servers: one for reading that is silent holds up one request, and not every second one', async () => {
  await silentServer('127.0.0.5');
  const panel = start({
    ...byHost,
    ...redis,
    PANEL_DB_READ_HOSTS: `127.0.0.5,${hosts.reader}`,
    PANEL_DB_CONNECT_TIMEOUT: '1.5',
  });
  const first = await subscriptions(panel);
  expect(first.servers).toEqual([hosts.reader]);
  expect(first.longest).toBeLessThan(2500);
  const later = await subscriptions(panel);
  expect(later.longest).toBeLessThan(1000);
  expect(await health(panel)).toMatchObject({ data: { database: true } });
});

test('separate servers: one for reading that refuses is a warning in the log, and the panel goes on', async () => {
  // this server has no such database, and the other one has
  await fillDatabase(hosts.writer, 'only_here');
  const other = { ...byHost, PANEL_DB_NAME: 'only_here' };
  await addOneWhoAsks(open(other).unit());
  const panel = start({ ...other, ...redis, PANEL_DB_READ_HOSTS: `${hosts.reader},${hosts.writer}` });
  expect((await subscriptions(panel)).servers).toEqual([hosts.writer]);
  expect(panel.output()).toMatch(/"level":40,.*"msg":"server 1 of PANEL_DB_READ_HOSTS cannot be used: PANEL_DB_NAME: /);
  expect(panel.output()).not.toContain(panelUser.PANEL_DB_PASSWORD);
});

/** What the server was told about texts, on this connection. */
const texts = (db: Unit): Promise<string> =>
  about(db, "CONCAT_WS(' ', @@character_set_client, @@character_set_results, @@collation_connection)");

test('the character set and the sorting rule are the ones that are set, on every server', async () => {
  const usual = open(split);
  const exact = open({ ...split, PANEL_DB_COLLATION: 'utf8mb4_bin' });
  const short = open({ ...split, PANEL_DB_CHARSET: 'utf8mb3', PANEL_DB_COLLATION: 'utf8mb3_general_ci' });
  expect(await texts(usual.unit())).toBe('utf8mb4 utf8mb4 utf8mb4_unicode_ci');
  expect(await texts(exact.unit())).toBe('utf8mb4 utf8mb4 utf8mb4_bin');
  expect(await texts(short.unit())).toBe('utf8mb3 utf8mb3 utf8mb3_general_ci');

  // and it has an effect: whether capitals count, and whether a sign of four bytes gets through
  expect(await about(usual.unit(), "'a' = 'A'")).toBe('1');
  expect(await about(exact.unit(), "'a' = 'A'")).toBe('0');
  const sign = async (database: Database): Promise<unknown> =>
    (await database.unit().selectFrom('config').select('value').where('item', '=', 'a_sign').executeTakeFirst())?.value;
  // on the server for reading, because that is where it is read
  await setSetting(open({ PANEL_DB_HOST: hosts.reader }).unit(), 'a_sign', '🐰');
  expect([await sign(usual), await sign(short)]).toEqual(['🐰', '?']);
});

test('without a sorting rule, the one of the character set counts', async () => {
  expect(await texts(open({ PANEL_DB_CHARSET: 'utf8mb3' }).unit())).toBe('utf8mb3 utf8mb3 utf8mb3_unicode_ci');
});

const secret = 'a-wrong-password-of-the-database';
test.each([
  ['a wrong password', { PANEL_DB_PASSWORD: secret }, 'PANEL_DB_USER, PANEL_DB_PASSWORD: '],
  ['an unknown user', { PANEL_DB_USER: 'nobody', PANEL_DB_PASSWORD: secret }, 'PANEL_DB_USER, PANEL_DB_PASSWORD: '],
  ['an unknown database', { PANEL_DB_NAME: 'nothing_here' }, 'PANEL_DB_NAME: '],
  ['a database that the user has no right to', { PANEL_DB_NAME: 'mysql' }, 'PANEL_DB_NAME: '],
  ['a prefix that is not empty', { PANEL_DB_TABLE_PREFIX: 'x_' }, 'PANEL_DB_TABLE_PREFIX: must be empty'],
  [
    'a sorting rule that the server does not have',
    { PANEL_DB_COLLATION: 'utf8mb4_nowhere_ci' },
    'PANEL_DB_COLLATION: ',
  ],
])('%s stops the start, with one line that names the key and holds no secret', async (_, wrong, line) => {
  const panel = start({ ...byHost, ...redis, ...wrong });
  expect(await panel.ended()).toBe(1);
  const said = panel.output().trim().split('\n');
  expect(said).toEqual(['panel-api: the configuration is not valid', expect.stringContaining(line)]);
  for (const one of [secret, panelUser.PANEL_DB_PASSWORD, 'the-key-of-the-installation']) {
    expect(panel.output()).not.toContain(one);
  }
});

test('a refusal that passes does not stop the start: too many connections', async () => {
  const most = String(await look(hosts.reader, 'SELECT @@max_connections'));
  atEnd.push(() => look(hosts.reader, `SET GLOBAL max_connections = ${most}`));
  // the least that the server takes, and as many as one pool opens; the administrator can still get in
  await look(hosts.reader, 'SET GLOBAL max_connections = 10');
  const others = open({ PANEL_DB_HOST: hosts.reader });
  await Promise.all(Array.from({ length: 10 }, () => sql`SELECT SLEEP(0.2)`.execute(others.unit())));
  const panel = start({ ...byHost, ...redis, PANEL_DB_HOST: hosts.reader });
  expect(await health(panel)).toMatchObject({ data: { up: true, database: false } });
  expect(panel.output()).toContain('"code":"ER_CON_COUNT_ERROR"');
});

test('a database that is silent does not hold up the start', async () => {
  const relay = await relayTo(configOf({}).database.server);
  atEnd.push(relay.close);
  relay.silence();
  const at = { PANEL_DB_HOST: relay.address.host, PANEL_DB_PORT: String(relay.address.port) };
  const from = now();
  const panel = start({ ...byHost, ...redis, ...at });
  await panel.listening();
  // the program itself needs about a second, and it gives the database one more
  expect(now() - from).toBeLessThan(4500);
  expect(await health(panel)).toMatchObject({ data: { up: true, database: false } });
});

test('the time to wait for a connection, with a server that is silent', async () => {
  const relay = await relayTo(configOf({}).database.server);
  atEnd.push(relay.close);
  relay.silence();
  const at = { PANEL_DB_HOST: relay.address.host, PANEL_DB_PORT: String(relay.address.port) };
  const { ms, error } = await timed(serverOf(open({ ...at, PANEL_DB_CONNECT_TIMEOUT: '0.7' }).unit()));
  expect(error instanceof DatabaseError && error.code).toBe('ENOANSWER');
  expect(ms).toBeGreaterThan(690);
  expect(ms).toBeLessThan(1500);
});

test('the time to wait for an answer, with a server that falls silent and with a question that is slow', async () => {
  const relay = await relayTo(configOf({}).database.server);
  atEnd.push(relay.close);
  const at = { PANEL_DB_HOST: relay.address.host, PANEL_DB_PORT: String(relay.address.port) };
  const database = open({ ...at, PANEL_DB_READ_TIMEOUT: '2' });

  const slow = await timed(sql`SELECT SLEEP(20)`.execute(database.unit()));
  expect(slow.error instanceof DatabaseError && slow.error.code).toBe('ER_STATEMENT_TIMEOUT');
  expect(slow.ms).toBeGreaterThan(1700);
  expect(slow.ms).toBeLessThan(2000);

  expect(await serverOf(database.unit())).toBe(hosts.writer);
  relay.silence();
  const silent = await timed(serverOf(database.unit()));
  expect(silent.error instanceof DatabaseError && silent.error.code).toBe('ENOANSWER');
  expect(silent.ms).toBeGreaterThan(1990);
  expect(silent.ms).toBeLessThan(2800);
});
