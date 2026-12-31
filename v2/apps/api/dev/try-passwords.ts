/**
 * Signs in with passwords for which PHP says whether they are right, for `panel check sign-in`:
 *
 *   node apps/api/dev/try-passwords.ts <hashes.txt>
 *
 * The first line of the file is about the file. Each further one is JSON with a hash, a salt, and passwords that are
 * right or wrong. Every hash becomes an account in a database of its own, and every password goes through
 * POST /api/v1/session. Prints one JSON list with an entry for each hash: what came out for every password, in order.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { problem } from '@panel/contract';
import { systemClock } from '@panel/core';
import { openDatabase } from '@panel/db';
import { createThrowaway, readMigrations, testServer } from '@panel/db/tools';
import { z } from 'zod';
import { NodeAddresses } from '../src/access/node-address.ts';
import { createApp, type App } from '../src/app.ts';
import { parseConfig } from '../src/config/config.ts';
import { session } from '../src/features/session/index.ts';
import { createLog } from '../src/log/log.ts';
import { PasswordQueue } from '../src/passwords/queue.ts';
import { createRedis } from '../src/redis/client.ts';
import { authenticateBySession } from '../src/sessions/authenticate.ts';

const line = z.object({ hash: z.string(), salt: z.string(), right: z.array(z.string()), wrong: z.array(z.string()) });
const [file = ''] = process.argv.slice(2);
const [, ...lines] = readFileSync(file, 'utf8').trim().split('\n');
const hashes = lines.map((text) => line.parse(JSON.parse(text)));

const origin = 'https://panel.example.com';
const prefix = `${process.env['PANEL_REDIS_PREFIX'] ?? ''}try-${randomUUID()}:`;
const configFor = (salt: string) =>
  parseConfig({
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('PANEL_REDIS_'))),
    PANEL_ENV: 'test',
    PANEL_REDIS_PREFIX: prefix,
    PANEL_KEY: 'the key of this program',
    PANEL_NODE_API: 'false',
    PANEL_BASE_URL: origin,
    PANEL_TRUSTED_PROXIES: '127.0.0.1',
    PANEL_PASSWORD_SALT: salt,
    // the database is handed over below
    PANEL_DB_HOST: '127.0.0.1',
    PANEL_DB_NAME: 'none',
    PANEL_DB_USER: 'none',
  });

const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: readMigrations() });
const database = openDatabase(options);
const log = createLog(systemClock, 'silent');
const redis = createRedis(configFor('').redis, log);
await redis.connect();
// more at one time than the panel does: the hashes are slow on purpose, and nobody else is waiting
const nodeAddresses = new NodeAddresses(database, systemClock);
const passwordQueue = new PasswordQueue(systemClock, { shared: 8, waiting: hashes.length * 100 });

/** One panel for each salt, since the salt belongs to the configuration. */
const panels = new Map<string, App>();
function panelFor(salt: string): App {
  const config = configFor(salt);
  const authenticate = authenticateBySession({ config, clock: systemClock, database });
  const clocks = { clock: systemClock, realTime: systemClock };
  const services = { config, ...clocks, log, redis, database, authenticate, passwordQueue, nodeAddresses };
  const app = panels.get(salt) ?? createApp(services, { features: [session] });
  panels.set(salt, app);
  return app;
}

let senders = 0;
/** Every try comes from an address of its own, so that no limit gets in the way. */
async function signIn(app: App, email: string, password: string): Promise<string> {
  const response = await app.request('/api/v1/session', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      'x-forwarded-for': `2001:db8:0:${(++senders).toString(16)}::1`,
    },
    body: JSON.stringify({ email, password }),
  });
  if (response.status === 200) return 'right';
  const { code } = problem.parse(await response.json());
  return code === 'wrong_email_or_password' ? 'wrong' : `answered with ${response.status} ${code}`;
}

try {
  const results = await Promise.all(
    hashes.map(async ({ hash, salt, right, wrong }, index) => {
      const name = `account-${index}`;
      const email = `${name}@example.com`;
      const row = { user_name: name, email, pass: hash, passwd: name, uuid: randomUUID(), port: 1024, api_token: name };
      await database.unit().insertInto('user').values(row).execute();
      const app = panelFor(salt);
      const signInWith = (passwords: readonly string[]) => Promise.all(passwords.map((one) => signIn(app, email, one)));
      return { right: await signInWith(right), wrong: await signInWith(wrong) };
    }),
  );
  console.log(JSON.stringify(results));
} finally {
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(keys.map((key) => key.slice(prefix.length)));
  redis.disconnect();
  await database.close();
  await drop();
}
