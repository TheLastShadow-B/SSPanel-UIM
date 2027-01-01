/**
 * Asks the panel whatever `panel check nodes-api` wants to know, and prints what it answered:
 *
 *   node apps/api/dev/ask-nodes.ts <questions.json>
 *
 * The file holds the content of a database, the zone of the panel, settings of nodes that the database itself would
 * refuse, who signs in, and the questions: who asks, for which address, and at which moment. Prints one JSON object with the answers in the same
 * order and everything that was logged.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { systemClock, type Clock } from '@panel/core';
import { openDatabase, type Database } from '@panel/db';
import { createThrowaway, inSession, loadDataset, parseDataset, readMigrations, testServer } from '@panel/db/tools';
import { z } from 'zod';
import { NodeAddresses } from '../src/access/node-address.ts';
import type { Authenticate, Grants } from '../src/access/principal.ts';
import { createApp, type App } from '../src/app.ts';
import { parseConfig } from '../src/config/config.ts';
import { features } from '../src/features/index.ts';
import { createLog } from '../src/log/log.ts';
import { PasswordQueue } from '../src/passwords/queue.ts';
import { createRedis } from '../src/redis/client.ts';
import { authenticateBySession } from '../src/sessions/authenticate.ts';
import { watched } from '../src/testing/database.ts';
import { storedPassword } from '../src/testing/stored.ts';

const questions = z.object({
  dataset: z.unknown().transform(parseDataset),
  zone: z.string(),
  settings: z.array(z.object({ node: z.int(), text: z.string() })),
  /** The numbers of accounts, by the name under which they ask. */
  people: z.record(z.string(), z.string()),
  /** Callers without an account, by what they may do. */
  agents: z.record(z.string(), z.partialRecord(z.enum(['nodes', 'probes', 'customers']), z.enum(['read', 'edit']))),
  asks: z.array(
    z.object({
      as: z.string(),
      path: z.string(),
      method: z.literal('HEAD').optional(),
      at: z.int(),
      away: z.boolean().optional(),
    }),
  ),
});
const [file = ''] = process.argv.slice(2);
const { dataset, zone, settings, people, agents, asks } = questions.parse(JSON.parse(readFileSync(file, 'utf8')));

const origin = 'https://panel.example.com';
const prefix = `${process.env['PANEL_REDIS_PREFIX'] ?? ''}ask-${randomUUID()}:`;
const config = parseConfig({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('PANEL_REDIS_'))),
  PANEL_ENV: 'test',
  PANEL_TIME_ZONE: zone,
  PANEL_REDIS_PREFIX: prefix,
  PANEL_KEY: 'the key of this program',
  PANEL_NODE_API: 'false',
  PANEL_BASE_URL: origin,
  // the database is handed over below
  PANEL_DB_HOST: '127.0.0.1',
  PANEL_DB_NAME: 'none',
  PANEL_DB_USER: 'none',
});

let time = Math.min(...asks.map(({ at }) => at));
const clock: Clock = { now: () => new Date(time * 1000) };
let logged = '';
const log = createLog(clock, 'trace', { write: (line) => void (logged += line) });
const redis = createRedis(config.redis, log);
await redis.connect();

let statements = 0;
function panelOn(database: Database): App {
  const bySession = authenticateBySession({ config, clock, database });
  const authenticate: Authenticate = (credentials, sender) => {
    if (credentials.kind !== 'key') return bySession(credentials, sender);
    const grants: Grants | undefined = agents[credentials.key];
    return Promise.resolve(grants && { id: `agent:${credentials.key}`, grants });
  };
  const own = { config, clock, realTime: systemClock, log, redis, database, authenticate };
  const passwordQueue = new PasswordQueue(systemClock);
  const nodeAddresses = new NodeAddresses(database, systemClock);
  return createApp({ ...own, passwordQueue, nodeAddresses }, { features });
}

const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: readMigrations() });
const database = openDatabase(options);
const nowhere = openDatabase({ ...options, server: { host: '127.0.0.1', port: 1 } });
try {
  await loadDataset(options, dataset);
  await inSession(options, async (session) => {
    await session.run('SET SESSION check_constraint_checks = 0');
    for (const { node, text } of settings) {
      await session.run('UPDATE node SET custom_config = ? WHERE id = ?', [text, node]);
    }
  });

  const panel = panelOn(watched(database, { sent: () => (statements += 1) }));
  const away = panelOn(nowhere);
  const cookies = new Map<string, string>();
  for (const [name, id] of Object.entries(people)) {
    const password = `the password of ${name}`;
    const row = { pass: await storedPassword(password), email: `${name}@example.com` };
    await database.unit().updateTable('user').set(row).where('id', '=', id).execute();
    const response = await panel.request('/api/v1/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: row.email, password, remember: true }),
    });
    if (response.status !== 200) throw new Error(`${name} could not sign in: ${await response.text()}`);
    cookies.set(
      name,
      response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
    );
  }

  const answers: unknown[] = [];
  for (const { as, path, method = 'GET', at, away: isAway } of asks) {
    time = at;
    statements = 0;
    const cookie = cookies.get(as);
    const headers: Record<string, string> =
      cookie !== undefined ? { cookie } : as in agents ? { authorization: `Bearer ${as}` } : {};
    const response = await (isAway ? away : panel).request(path, { method, headers });
    const head = JSON.stringify([...response.headers]);
    answers.push({ status: response.status, head, body: await response.text(), statements });
  }
  console.log(JSON.stringify({ answers, logged }));
} finally {
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(keys.map((key) => key.slice(prefix.length)));
  redis.disconnect();
  await Promise.all([database.close(), nowhere.close()]);
  await drop();
}
