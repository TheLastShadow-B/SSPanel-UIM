import { lookup } from 'node:dns/promises';
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fixedClock } from '@panel/core';
import { relayTo, type Relay } from '@panel/db/testing';
import type { Redis } from 'ioredis';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { createLog } from '../../log/log.ts';
import { createRedis } from '../../redis/client.ts';
import { makeAuthority, type Authority } from './certificates.ts';
import { start, timed } from './program.ts';
import { byHost, configOf, fillDatabase, hosts, redisFolder, redisRoot, sockets } from './servers.ts';

const atEnd: (() => unknown)[] = [];
afterEach(async () => {
  for (const work of atEnd.splice(0).reverse()) await work();
});

/** The way of the program: from the environment to a client, and what it logs. */
function client(environment: Readonly<Record<string, string>>): {
  readonly redis: Redis;
  readonly logged: () => string;
} {
  let lines = '';
  const log = createLog(fixedClock(new Date(0)), 'trace', { write: (line) => void (lines += line) });
  const redis = createRedis(configOf(environment).redis, log);
  atEnd.push(() => {
    redis.disconnect();
  });
  return { redis, logged: () => lines };
}
async function connected(environment: Readonly<Record<string, string>>): Promise<Redis> {
  const { redis } = client(environment);
  await redis.connect();
  return redis;
}

/** What Redis says about a connection, such as its address and its user. */
const infoOf = async (redis: Redis, what: string): Promise<string | undefined> =>
  new RegExp(`(?:^| )${what}=(\\S*)`).exec(String(await redis.call('CLIENT', 'INFO')))?.[1];

/** Connects as the program does, and says what it logs. Nothing may get through. */
async function refusal(environment: Readonly<Record<string, string>>): Promise<unknown> {
  const { redis, logged } = client(environment);
  await expect(redis.connect()).rejects.toThrow();
  await expect(redis.ping()).rejects.toThrow();
  const [line = '', ...more] = logged().trim().split('\n');
  expect(more).toEqual([]);
  expect(line).toContain('"msg":"Redis does not answer"');
  return /"code":"([^"]*)"/.exec(line)?.[1];
}

const open = { PANEL_REDIS_HOST: hosts.redis };
const locked = { PANEL_REDIS_HOST: hosts.lockedRedis };
const ownUser = { PANEL_REDIS_USER: 'panel', PANEL_REDIS_PASSWORD: 'the-password-of-the-redis-user' };
const secure = { ...redisRoot, PANEL_REDIS_PORT: '6380', PANEL_REDIS_TLS: 'true' };
let authority: Authority;
let stranger: Authority;

beforeAll(async () => {
  await fillDatabase(hosts.writer, 'for_redis');
  const root = await connected(redisRoot);
  await root.call('ACL', 'SETUSER', 'panel', 'reset', 'on', `>${ownUser.PANEL_REDIS_PASSWORD}`, '~panel:*', '+@all');
  authority = await makeAuthority(redisFolder, 'authority');
  stranger = await makeAuthority(redisFolder, 'stranger');
  const { certificate, key } = await authority.sign(hosts.lockedRedis);
  const settings = {
    'tls-cert-file': `/data/${basename(certificate)}`,
    'tls-key-file': `/data/${basename(key)}`,
    'tls-auth-clients': 'no',
    'tls-port': '6380',
  };
  await root.call('CONFIG', 'SET', ...Object.entries(settings).flat());
});

test('by host and port, and every key begins with the prefix', async () => {
  const relay = await relayTo({ host: hosts.redis, port: 6379 });
  atEnd.push(relay.close);
  const at = { PANEL_REDIS_HOST: relay.address.host, PANEL_REDIS_PORT: String(relay.address.port) };
  const redis = await connected({ ...at, PANEL_REDIS_PREFIX: 'by-port:' });
  await redis.set('it', 'there');
  expect(relay.opened).toBe(1);
  // seen by somebody else, who adds another prefix
  expect(await (await connected({ ...open, PANEL_REDIS_PREFIX: 'by-' })).get('port:it')).toBe('there');
});

test('by socket', async () => {
  const redis = await connected({ PANEL_REDIS_HOST: sockets.redis, PANEL_REDIS_PORT: '1' });
  expect(await infoOf(redis, 'laddr')).toBe('/data/redis.sock:0');
  await redis.set('by-socket', 'there');
  expect(await (await connected(open)).get('by-socket')).toBe('there');
});

test('the number of the database', async () => {
  const third = await connected({ ...open, PANEL_REDIS_DB: '3' });
  expect(await infoOf(third, 'db')).toBe('3');
  await third.set('in-the-third', 'there');
  expect(await (await connected(open)).get('in-the-third')).toBeNull();
});

test('a database that the server does not have is an error, and the panel writes into no other one', async () => {
  const { redis, logged } = client({ ...open, PANEL_REDIS_DB: '99' });
  await expect(redis.connect()).rejects.toThrow();
  await expect(redis.set('lost', 'x')).rejects.toThrow();
  expect(logged()).toMatch(/"code":"ERR","msg":"Redis does not answer: it refuses the database of PANEL_REDIS_DB"/);
  expect(await (await connected(open)).get('lost')).toBeNull();
});

test('a password alone', async () => {
  const redis = await connected(redisRoot);
  expect(await redis.call('ACL', 'WHOAMI')).toBe('default');
  expect(await refusal(locked)).toBe('NOAUTH');
  expect(await refusal({ ...locked, PANEL_REDIS_PASSWORD: 'a-wrong-password' })).toBe('WRONGPASS');
});

test('a user with a password, and a user without one does not count', async () => {
  const redis = await connected({ ...locked, ...ownUser });
  expect(await redis.call('ACL', 'WHOAMI')).toBe('panel');
  // the rights are those of the user: only keys with the usual prefix
  await redis.set('mine', 'there');
  await expect((await connected({ ...locked, ...ownUser, PANEL_REDIS_PREFIX: 'other:' })).get('x')).rejects.toThrow(
    /NOPERM/,
  );
  expect(await refusal({ ...locked, ...ownUser, PANEL_REDIS_PASSWORD: 'a-wrong-password' })).toBe('WRONGPASS');
  expect(await (await connected({ ...open, PANEL_REDIS_USER: 'nobody' })).call('ACL', 'WHOAMI')).toBe('default');
});

test('TLS with a certificate of an authority of our own', async () => {
  const redis = await connected({ ...secure, PANEL_REDIS_TLS_CA_FILE: authority.file });
  await redis.set('by-tls', 'there');
  expect(await infoOf(redis, 'laddr')).toMatch(/:6380$/);
  // that port speaks nothing else
  expect(await refusal({ ...secure, PANEL_REDIS_TLS: 'false' })).not.toBe('');
  expect(await (await connected(redisRoot)).get('by-tls')).toBe('there');
});

test('TLS is refused when the authority is not known', async () => {
  expect(await refusal(secure)).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
  expect(await refusal({ ...secure, PANEL_REDIS_TLS_CA_FILE: stranger.file })).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
});

test('TLS is refused when the certificate is for another name', async () => {
  // the same server under its address, which the certificate does not name
  const { address } = await lookup(hosts.lockedRedis);
  const other = { ...secure, PANEL_REDIS_HOST: address, PANEL_REDIS_TLS_CA_FILE: authority.file };
  expect(await refusal(other)).toBe('ERR_TLS_CERT_ALTNAME_INVALID');
});

test('a file without a certificate stops the start, and so does one that is not there', async () => {
  const broken = join(redisFolder, 'broken.crt');
  writeFileSync(broken, 'not a certificate\n');
  for (const [file, line] of [
    [broken, 'PANEL_REDIS_TLS_CA_FILE: names a file without a certificate'],
    [join(redisFolder, 'none'), 'PANEL_REDIS_TLS_CA_FILE: names a file that cannot be read'],
  ] as const) {
    const panel = start({ ...byHost, ...secure, PANEL_REDIS_TLS_CA_FILE: file });
    expect(await panel.ended()).toBe(1);
    expect(panel.output().trim().split('\n')).toEqual(['panel-api: the configuration is not valid', line]);
  }
});

/** A Redis behind a line that can fall silent. */
async function behindRelay(port = 6379): Promise<{ readonly relay: Relay; readonly at: Record<string, string> }> {
  const relay = await relayTo({ host: port === 6379 ? hosts.redis : hosts.lockedRedis, port });
  atEnd.push(relay.close);
  return { relay, at: { PANEL_REDIS_HOST: relay.address.host, PANEL_REDIS_PORT: String(relay.address.port) } };
}

test('the time to wait for a connection, with a server that is silent, with and without TLS', async () => {
  for (const more of [{}, { PANEL_REDIS_TLS: 'true', PANEL_REDIS_TLS_CA_FILE: authority.file }]) {
    const { relay, at } = await behindRelay();
    relay.silence();
    // the time for an answer is the usual one, which is much longer
    const { redis, logged } = client({ ...at, ...more, PANEL_REDIS_CONNECT_TIMEOUT: '0.7' });
    const { ms, error } = await timed(redis.connect());
    expect(error).toBeInstanceOf(Error);
    expect(ms).toBeGreaterThan(690);
    expect(ms).toBeLessThan(1500);
    expect(logged()).toMatch(/"code":"(ENOANSWER|ETIMEDOUT)"/);
  }
});

test('the time to wait for an answer, with a server that falls silent; the connection is then given up', async () => {
  const { relay, at } = await behindRelay();
  const redis = await connected({ ...at, PANEL_REDIS_READ_TIMEOUT: '1.2', PANEL_REDIS_CONNECT_TIMEOUT: '0.5' });
  expect(await redis.ping()).toBe('PONG');
  relay.silence();
  const closed = new Promise<void>((resolve) => redis.once('close', resolve));
  const { ms, error } = await timed(redis.ping());
  expect(error).toBeInstanceOf(Error);
  expect(ms).toBeGreaterThan(1190);
  expect(ms).toBeLessThan(1800);
  // whoever comes next hears at once that Redis is away
  await closed;
  expect((await timed(redis.ping())).ms).toBeLessThan(100);
  relay.heal();
  await expect.poll(() => redis.ping(), { timeout: 5000 }).toBe('PONG');
});

test('a request during which Redis falls silent fails in time, those after it at once, and all is well afterwards', async () => {
  const { relay, at } = await behindRelay();
  const database = { ...byHost, PANEL_DB_NAME: 'for_redis' };
  const panel = start({ ...database, ...at, PANEL_REDIS_READ_TIMEOUT: '1.2', PANEL_REDIS_CONNECT_TIMEOUT: '0.5' });
  const ping = '/mod_mu/func/ping?key=the-key-of-the-nodes';
  // on a database that is new the limits of requests are on, so each of these needs Redis
  expect(await panel.ask(ping)).toMatchObject({ status: 200 });
  relay.silence();
  const hit = await panel.ask(ping);
  expect(hit.status).toBe(500);
  expect(hit.ms).toBeGreaterThan(1100);
  expect(hit.ms).toBeLessThan(2200);
  for (let i = 0; i < 5; i++) {
    const next = await panel.ask(ping);
    expect(next.status).toBe(500);
    expect(next.ms).toBeLessThan(400);
  }
  expect(JSON.parse((await panel.ask('/api/v1/health')).body)).toEqual({
    data: { up: true, database: true, redis: false },
  });
  relay.heal();
  await expect.poll(async () => (await panel.ask(ping)).status, { timeout: 8000 }).toBe(200);
  expect(panel.output().match(/"msg":"Redis does not answer"/g)).toHaveLength(1);
});
