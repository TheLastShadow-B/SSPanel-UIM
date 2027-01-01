/**
 * What the operator's nodes cost with 25 nodes and a week of measurements, one a minute, with every attempt at every
 * target, as the largest panel has them:
 *
 *   v2/bin/panel run -- node v2/apps/api/dev/nodes-cost.ts
 *
 * Prints how the database goes about each statement (EXPLAIN), how many rows it touches, and the processor time of each
 * address, in the middle of 50 questions. It fills a database of its own, which takes some hundred MB for a minute.
 */
import { fixedClock, systemClock } from '@panel/core';
import { openDatabase, sql, type Database, type Unit } from '@panel/db';
import { createThrowaway, readMigrations, testServer } from '@panel/db/tools';
import { NodeAddresses } from '../src/access/node-address.ts';
import { createApp } from '../src/app.ts';
import { parseConfig } from '../src/config/config.ts';
import { nodes } from '../src/features/nodes/index.ts';
import { createLog } from '../src/log/log.ts';
import { PasswordQueue } from '../src/passwords/queue.ts';
import { createRedis } from '../src/redis/client.ts';

const nodeCount = 25;
const minutes = 7 * 1440;
const now = Date.UTC(2026, 2, 1, 1, 30, 0) / 1000;

const config = parseConfig({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('PANEL_REDIS_'))),
  PANEL_ENV: 'test',
  PANEL_KEY: 'the key of this program',
  PANEL_NODE_API: 'false',
  PANEL_BASE_URL: 'https://panel.example.com',
  // the database is handed over below
  PANEL_DB_HOST: '127.0.0.1',
  PANEL_DB_NAME: 'none',
  PANEL_DB_USER: 'none',
});

const reading = { raw: 'green', status: 'green', streak: 3, success: 20, attempts: 20, latency_ms: 50.5, targets: 2 };
const state = { ...reading, interval_seconds: 60 };
const states = JSON.stringify({ telecom: state, unicom: state, mobile: state });
const carriers = ['telecom', 'unicom', 'mobile'] as const;
const targets = Array.from({ length: 6 }, (_, index) => ({
  id: index + 1,
  carrier: carriers[index % 3] ?? 'telecom',
  label: `target ${index + 1}`,
  ip: `192.0.2.${index + 1}`,
  port: 443,
  group_id: 1,
}));
const results = JSON.stringify(
  targets.map(({ id, carrier, label }) => {
    const samples = Array.from({ length: 10 }, (_, index) => ({ latency_ms: 40.25 + index, error: null }));
    return { target_id: id, carrier, label, samples };
  }),
);

async function fill(db: Unit): Promise<void> {
  await db.deleteFrom('tcp_probe_target').execute();
  await db.insertInto('tcp_probe_target').values(targets).execute();
  const ids = Array.from({ length: nodeCount }, (_, index) => index + 1);
  await db
    .insertInto('node')
    .values(ids.map((id) => ({ id: BigInt(id), name: `香港 ${id}`, password: `${id}`, node_heartbeat: now - 20 })))
    .execute();
  await db
    .insertInto('tcp_probe')
    .values(ids.map((node_id) => ({ node_id, enabled: 1 })))
    .execute();
  await sql`
    INSERT INTO tcp_probe_round (node_id, minute, measured_at, config_hash, results, states)
    SELECT node.id, ${now / 60} - week.seq, ${now} - 60 * week.seq, 'x', ${results}, ${states}
    FROM ${sql.raw(`seq_${minutes - 1}_to_0`)} AS week JOIN node`.execute(db);
  // 50,000 lines of who was online, of whom 1,000 are
  await sql`
    INSERT INTO online_log (user_id, ip, node_id, first_time, last_time)
    SELECT seq, '3fff::1', 1 + seq % ${nodeCount}, 1, IF(seq <= 1000, ${now} - 30, ${now} - 100 - seq) FROM seq_1_to_50000`.execute(
    db,
  );
  await sql`ANALYZE TABLE node, online_log, tcp_probe, tcp_probe_round, tcp_probe_target`.execute(db);
}

/** The same database on one connection, so that it can be asked what it has done. */
function noting(database: Database, statements: { sql: string; parameters: readonly unknown[] }[]): Database {
  const unit = database.unit();
  const plugin: Parameters<Unit['withPlugin']>[0] = {
    transformQuery: ({ node, queryId }) => {
      const { sql: text, parameters } = unit.getExecutor().compileQuery(node, queryId);
      statements.push({ sql: text, parameters });
      return node;
    },
    transformResult: ({ result }) => Promise.resolve(result),
  };
  return { ...database, unit: () => unit.withPlugin(plugin) };
}

const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: readMigrations() });
const database = openDatabase({ ...options, maxConnections: 1 });
const redis = createRedis(config.redis, createLog(systemClock, 'silent'));
try {
  const db = database.unit();
  await fill(db);
  console.log(`${nodeCount} nodes, ${nodeCount * minutes} rounds`);

  const statements: { sql: string; parameters: readonly unknown[] }[] = [];
  const clock = fixedClock(new Date(now * 1000));
  const own = { config, clock, realTime: systemClock, redis, database: noting(database, statements) };
  const app = createApp(
    {
      ...own,
      log: createLog(clock, 'silent'),
      authenticate: () => Promise.resolve({ id: 'agent:1', grants: 'full' }),
      passwordQueue: new PasswordQueue(systemClock),
      nodeAddresses: new NodeAddresses(database, systemClock),
    },
    { features: [nodes] },
  );
  const ask = async (path: string): Promise<number> => {
    const response = await app.request(`/api/v1/admin/nodes${path}`, { headers: { authorization: 'Bearer x' } });
    if (response.status !== 200) throw new Error(`${path} was answered with ${response.status}`);
    return (await response.text()).length;
  };

  for (const [path, times] of [
    ['', 50],
    ['/status', 50],
    ['/1', 50],
    ['/1/connectivity', 10],
  ] as const) {
    statements.length = 0;
    await sql`FLUSH STATUS`.execute(db);
    const size = await ask(path);
    const { rows } = await sql<{ Value: string }>`SHOW SESSION STATUS LIKE 'Handler_read%'`.execute(db);
    const read = rows.reduce((sum, { Value }) => sum + Number(Value), 0);
    const sent = [...statements];
    const taken: number[] = [];
    for (let time = 0; time < times; time++) {
      const before = process.cpuUsage();
      await ask(path);
      const { user, system } = process.cpuUsage(before);
      taken.push((user + system) / 1000);
    }
    const middle = taken.toSorted((a, b) => a - b)[Math.floor(times / 2)] ?? 0;
    console.log(
      `\nGET /api/v1/admin/nodes${path}: ${middle.toFixed(1)} ms of processor time (the most ${Math.max(...taken).toFixed(1)}), ` +
        `${sent.length} statements, ${read} rows read, ${size} characters`,
    );
    for (const statement of sent) {
      console.log(`  ${statement.sql.replaceAll(/\s+/g, ' ').slice(0, 300)}`);
      // the parameters are numbers
      const values = statement.parameters.map(Number);
      const text = statement.sql.replaceAll('?', () => String(values.shift()));
      const plan = await sql<Record<string, unknown>>`EXPLAIN ${sql.raw(text)}`.execute(db);
      for (const step of plan.rows) {
        const { select_type, table, type, key, rows, Extra } = step;
        console.log(`    ${[select_type, table, type, key, rows, Extra].map(String).join(' | ')}`);
      }
    }
  }
} finally {
  redis.disconnect();
  await database.close();
  await drop();
}
