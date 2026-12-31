import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { get, type IncomingMessage, type RequestOptions } from 'node:http';
import { fixedClock, type FixedClock } from '@panel/core';
import { openDatabase, type Database } from '@panel/db';
import type { Redis } from 'ioredis';
import { afterAll } from 'vitest';
import { NodeAddresses } from '../access/node-address.ts';
import type { Authenticate, Principal } from '../access/principal.ts';
import { createApp, type App } from '../app.ts';
import { parseConfig, type Config } from '../config/config.ts';
import { createLog } from '../log/log.ts';
import { PasswordQueue } from '../passwords/queue.ts';
import { createRedis } from '../redis/client.ts';
import { authenticateBySession } from '../sessions/authenticate.ts';
import { nameOf } from '../routing/faults.ts';
import type { Feature } from '../routing/feature.ts';
import type { Services } from '../services.ts';
import type { Web } from '../web/web.ts';

export const baseUrl = 'https://panel.example.com';

export const testConfig = (more: Readonly<Record<string, string>> = {}): Config =>
  parseConfig({
    PANEL_ENV: 'test',
    PANEL_KEY: 'the key of the tests',
    PANEL_BASE_URL: baseUrl,
    PANEL_NODE_KEY: 'the node key of the tests',
    PANEL_DB_HOST: '127.0.0.1',
    PANEL_DB_NAME: 'panel',
    PANEL_DB_USER: 'panel',
    PANEL_DB_PASSWORD: 'the database password of the tests',
    ...more,
  });

/** A connection to the test machine's Redis, under a prefix of its own that is emptied afterwards. */
export async function testRedis(): Promise<Redis> {
  const { PANEL_REDIS_HOST, PANEL_REDIS_PREFIX = '' } = process.env;
  if (!PANEL_REDIS_HOST) throw new Error('PANEL_REDIS_HOST is not set: these tests need a Redis');
  const given = Object.fromEntries(
    Object.entries(process.env).flatMap(([key, value]) =>
      key.startsWith('PANEL_REDIS_') && value !== undefined ? [[key, value]] : [],
    ),
  );
  const prefix = `${PANEL_REDIS_PREFIX}test-${randomUUID()}:`;
  const redis = createRedis(testConfig({ ...given, PANEL_REDIS_PREFIX: prefix }).redis, silent);
  await redis.connect();
  afterAll(async () => {
    // KEYS knows nothing of the prefix that the client adds to every other command
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length > 0) await redis.del(keys.map((key) => key.slice(prefix.length)));
    redis.disconnect();
  });
  return redis;
}

const silent = createLog(fixedClock(new Date(0)), 'silent');

/** Sends a GET to a server that is listening. The body of the answer must be read, or thrown away. */
export const fetchFrom = (port: number, path: string, more: RequestOptions = {}): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    get({ port, path, ...more }, resolve).on('error', reject);
  });

/** The keys of the tests: `Bearer <name>` or the cookie `login=<name>` is this caller. */
export type Callers = Readonly<Record<string, Principal>>;

const authenticateAs =
  (callers: Callers): Authenticate =>
  (credentials) => {
    const name = credentials.kind === 'key' ? credentials.key : credentials.cookies['login'];
    return Promise.resolve(name === undefined ? undefined : callers[name]);
  };

export interface TestApp {
  readonly app: App;
  readonly services: Services;
  readonly clock: FixedClock;
  /** The time that limits of requests go by. It stands still too, and moves by itself. */
  readonly realTime: FixedClock;
  /** Everything that was logged, as it was written. */
  readonly logged: () => string;
}

export interface TestOptions {
  readonly features: readonly Feature[];
  readonly web?: Web;
  readonly callers?: Callers;
  /** Takes the place of the panel's own way to find out who is calling. */
  readonly authenticate?: Authenticate;
  readonly config?: Config;
  readonly redis?: Redis;
  readonly passwordQueue?: PasswordQueue;
  /** The database, or the parts of one that the test is about. Without it there is none that answers a query. */
  readonly database?: Partial<Database>;
}

/**
 * The application as it runs in production, with a clock that stands still and a log that can be read. Callers
 * are those that the test names; without `callers`, those who sign in. An answer that does not match its description becomes a 500.
 */
export function testApp({
  features,
  web,
  callers,
  authenticate = callers && authenticateAs(callers),
  config = testConfig(),
  redis,
  database,
  passwordQueue,
}: TestOptions): TestApp {
  const clock = fixedClock(new Date('2026-01-31T12:00:00Z'));
  const realTime = fixedClock(new Date('2027-01-01T00:00:00Z'));
  let lines = '';
  const all: Database = { ...openDatabase(config.database), ping: () => Promise.resolve(), ...database };
  const services: Services = {
    config,
    clock,
    realTime,
    log: createLog(clock, 'trace', { write: (line) => void (lines += line) }),
    redis: redis ?? createRedis(config.redis, silent),
    database: all,
    passwordQueue: passwordQueue ?? new PasswordQueue(realTime),
    nodeAddresses: new NodeAddresses(all, realTime),
    authenticate: authenticate ?? authenticateBySession({ config, clock, database: all }),
  };
  const app = createApp(services, {
    features,
    ...(web && { web }),
    onAnswer: (route, status, wrong) => {
      // `panel check api` collects these, to see that the answers of every route have been tried
      const file = process.env['PANEL_ANSWERS_FILE'];
      if (file) appendFileSync(file, `${JSON.stringify({ route: nameOf(route), status, wrong })}\n`);
    },
  });
  return { app, services, clock, realTime, logged: () => lines };
}
