/**
 * What the panel does when many nodes report in the same second, and when a node sends a report again:
 *
 *   v2/bin/panel run -- node v2/apps/api/dev/burst.ts [name …]
 *
 * It starts the panel as a program, on a database of its own, and is a node like the real program is: it waits 5
 * seconds for an answer, then sends the same bytes again, up to three times. Without names it plays everything, in less
 * than a minute. It writes a line for each and ends with 1 when something is not as it should be. `panel check` does not
 * run it, because how long something takes says little on a machine where other checks are running.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { systemClock } from '@panel/core';
import { openDatabase, sql } from '@panel/db';
import { createThrowaway, readMigrations, testServer } from '@panel/db/tools';
import { z } from 'zod';

const customers = 10_000;
const nodes = 100;
const nodeKey = 'the node key of this program';
const ms = (): number => systemClock.now().getTime();

const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: readMigrations() });
const database = openDatabase(options);
const db = database.unit();

/** The panel, which can be killed and started again. */
class Panel {
  #child: ChildProcess | undefined;
  port = 0;

  async start(): Promise<void> {
    if (!('host' in options.server)) throw new Error('this needs the address of a database server');
    const redis = Object.entries(process.env).filter(([key]) => key.startsWith('PANEL_REDIS_'));
    const child = spawn(process.execPath, [join(import.meta.dirname, '../src/main.ts')], {
      env: {
        ...Object.fromEntries(redis),
        PATH: process.env['PATH'],
        PANEL_ENV: 'production',
        PANEL_REDIS_PREFIX: `${process.env['PANEL_REDIS_PREFIX'] ?? ''}burst-${randomUUID()}:`,
        PANEL_HTTP_PORT: '0',
        PANEL_KEY: 'the key of this program',
        PANEL_NODE_KEY: nodeKey,
        PANEL_BASE_URL: 'https://panel.example.com',
        PANEL_DB_HOST: options.server.host,
        PANEL_DB_PORT: String(options.server.port),
        PANEL_DB_NAME: options.name,
        PANEL_DB_USER: options.user,
        PANEL_DB_PASSWORD: options.password,
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    this.#child = child;
    const listening = z.object({ msg: z.literal('listening'), port: z.number() });
    for await (const line of createInterface({ input: child.stdout })) {
      const said = listening.safeParse(JSON.parse(line));
      if (!said.success) continue;
      this.port = said.data.port;
      child.stdout.resume();
      return;
    }
    throw new Error('the panel did not start');
  }

  async kill(): Promise<void> {
    const child = this.#child;
    if (child?.exitCode !== null || child.signalCode !== null) return;
    const ended = once(child, 'exit');
    child.kill('SIGKILL');
    await ended;
  }

  /** The most memory that it has used since it was started. */
  get megabytes(): number {
    const status = readFileSync(`/proc/${this.#child?.pid ?? 'self'}/status`, 'utf8');
    return Math.round(Number(/VmHWM:\s+(\d+)/.exec(status)?.[1]) / 1024);
  }
}
const panel = new Panel();

/** One request. Gives the body of the answer, or nothing when none came in time. */
const ask = (path: string, body?: string, patienceMs = 5000): Promise<string | undefined> =>
  new Promise((resolve) => {
    const query = path.includes('?') ? '&' : '?';
    const outgoing = request(
      {
        host: '127.0.0.1',
        port: panel.port,
        path: `/mod_mu${path}${query}key=${encodeURIComponent(nodeKey)}`,
        method: body === undefined ? 'GET' : 'POST',
        agent: false,
        headers: {
          host: 'panel.example.com',
          ...(body !== undefined && { 'content-length': Buffer.byteLength(body) }),
        },
        signal: AbortSignal.timeout(patienceMs),
      },
      (incoming) => {
        let text = '';
        incoming
          .setEncoding('utf8')
          .on('data', (part: string) => (text += part))
          .on('error', () => {
            resolve(undefined);
          })
          .on('end', () => {
            resolve(text);
          });
      },
    );
    outgoing
      .on('error', () => {
        resolve(undefined);
      })
      .end(body);
  });

interface Sent {
  readonly heard: boolean;
  readonly tries: number;
  /** From the first sending to the answer. */
  readonly ms: number;
}

/** Sends a report as the program on a node does. */
async function report(path: string, body: string): Promise<Sent> {
  const begin = ms();
  for (let tries = 1; ; tries++) {
    const heard = (await ask(path, body)) === '{"ret":1,"msg":"ok"}';
    if (heard || tries === 4) return { heard, tries, ms: ms() - begin };
    await wait(100 + Math.random() * 1900);
  }
}

const some = (count: number, from: number): number[] =>
  // 7919 has no divisor in common with the number of customers, so nobody is there twice
  Array.from({ length: count }, (_, at) => ((from * 137 + at * 7919) % customers) + 1);
const traffic = (ids: readonly number[]): string =>
  JSON.stringify({ data: ids.map((user_id) => ({ user_id, u: 1000 + (user_id % 7), d: 50_000 + (user_id % 11) })) });
const bytesIn = (body: string): number => {
  const { data } = z.object({ data: z.array(z.object({ u: z.number(), d: z.number() })) }).parse(JSON.parse(body));
  return data.reduce((sum, { u, d }) => sum + u + d, 0);
};

/** How often traffic was booked, in the rows of the customers, of the nodes and of the hours. 1 is right. */
async function booked(bodies: readonly string[]): Promise<number[]> {
  const sum = bodies.reduce((all, body) => all + bytesIn(body), 0);
  const user = await db
    .selectFrom('user')
    .select(sql<string>`sum(u + d)`.as('sum'))
    .executeTakeFirstOrThrow();
  const node = await db
    .selectFrom('node')
    .select(sql<string>`sum(node_bandwidth)`.as('sum'))
    .executeTakeFirstOrThrow();
  const days = await db.selectFrom('hourly_usage').select('usage').execute();
  const hours = days.flatMap(({ usage }) => z.array(z.number()).parse(JSON.parse(usage)));
  return [Number(user.sum), Number(node.sum), hours.reduce((all, hour) => all + hour, 0)].map((one) => one / sum);
}

/** Does something, and measures meanwhile how long a small request has to wait. */
async function besides<T>(work: Promise<T>): Promise<{ result: T; longest: number }> {
  const state = { isDone: false };
  let longest = 0;
  const finished = work.finally(() => (state.isDone = true));
  while (!state.isDone) {
    const begin = ms();
    await ask('/func/ping', undefined, 60_000);
    longest = Math.max(longest, ms() - begin);
    await wait(20);
  }
  return { result: await finished, longest };
}

const counts = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const whole = (ms: number): string => `${Math.round(ms)} ms`;

/** Says what came of it. `right` is what has to be true. */
function say(name: string, right: Readonly<Record<string, boolean>>, numbers: Readonly<Record<string, unknown>>): void {
  const wrong = Object.entries(right).flatMap(([what, is]) => (is ? [] : [what]));
  const text = Object.entries(numbers).map(([what, value]) => `${what} ${String(value)}`);
  console.log(
    `${name.padEnd(10)} ${wrong.length === 0 ? 'good' : `WRONG: not ${wrong.join(', not ')}`}\n  ${text.join('; ')}`,
  );
  if (wrong.length > 0) process.exitCode = 1;
}
const factors = (all: readonly number[]): string => all.map((one) => counts.format(one)).join(' / ');
const isOnce = (all: readonly number[]): boolean => all.every((one) => one === 1);

/** So many nodes send a report each, within one second. */
const fromMany = (count: number, path: string, bodies: readonly string[]) =>
  besides(
    Promise.all(
      Array.from({ length: count }, async (_, at) => {
        await wait(Math.random() * 1000);
        return report(`${path}?node_id=${at + 1}`, bodies[at] ?? '');
      }),
    ),
  );
const numbersOf = ({ result, longest }: Awaited<ReturnType<typeof fromMany>>) => {
  const times = result.map(({ ms }) => ms).sort((a, b) => a - b);
  return {
    'sent in all': result.reduce((sum, { tries }) => sum + tries, 0),
    'half answered after': whole(times[Math.floor(times.length / 2)] ?? 0),
    'the last after': whole(times.at(-1) ?? 0),
    'a small request waited at most': whole(longest),
    'memory at most': `${panel.megabytes} MB`,
  };
};

/** Keeps a customer locked for so long, as a job of the panel or somebody at the database can. */
const lock = (id: number, ms: number): Promise<void> =>
  db.transaction().execute(async (trx) => {
    await trx.selectFrom('user').select('id').where('id', '=', String(id)).forUpdate().execute();
    await wait(ms);
  });

const plays: Readonly<Record<string, () => Promise<void>>> = {
  /** 100 nodes with 1,000 of the same customers each. */
  many: async () => {
    const bodies = Array.from({ length: nodes }, (_, at) => traffic(some(1000, at)));
    const all = await fromMany(nodes, '/users/traffic', bodies);
    const factor = await booked(bodies);
    const right = {
      'booked once': isOnce(factor),
      'every node heard': all.result.every(({ heard }) => heard),
      'below 500 ms for a small request': all.longest <= 500,
      'below 500 MB': panel.megabytes < 500,
    };
    say('many', right, { 'booked in customers / nodes / hours': factors(factor), ...numbersOf(all) });
  },

  /** 25 nodes with 300 customers each. */
  usual: async () => {
    const bodies = Array.from({ length: 25 }, (_, at) => traffic(some(300, at)));
    const all = await fromMany(bodies.length, '/users/traffic', bodies);
    const factor = await booked(bodies);
    const right = {
      'booked once': isOnce(factor),
      'each within a second': all.result.every(({ heard, ms }) => heard && ms <= 1000),
    };
    say('usual', right, { 'booked in customers / nodes / hours': factors(factor), ...numbersOf(all) });
  },

  /** The addresses of 1,000 customers from one node, new and known, and then from 100 nodes. */
  addresses: async () => {
    const body = (from: number): string =>
      JSON.stringify({ data: some(1000, from).map((user_id) => ({ user_id, ip: `192.0.2.${user_id % 250}` })) });
    const added = await report('/users/aliveip?node_id=1', body(0));
    const known = await report('/users/aliveip?node_id=1', body(0));
    const bodies = Array.from({ length: nodes }, (_, at) => body(at));
    const all = await fromMany(nodes, '/users/aliveip', bodies);
    const right = {
      'below 300 ms alone': added.ms < 300 && known.ms < 300,
      'every node heard': all.result.every(({ heard }) => heard),
      'below 500 ms for a small request': all.longest <= 500,
    };
    say('addresses', right, { '1,000 new': whole(added.ms), 'the same again': whole(known.ms), ...numbersOf(all) });
  },

  /** The panel is held up for 7 seconds, longer than a node waits. */
  held: async () => {
    const bodies = [traffic(some(300, 1))];
    const locked = lock(some(1, 1)[0] ?? 1, 7000);
    await wait(100);
    const sent = await report('/users/traffic?node_id=1', bodies[0] ?? '');
    await locked;
    const factor = await booked(bodies);
    const right = { 'booked once': isOnce(factor), 'the node heard': sent.heard };
    say('held', right, {
      'booked in customers / nodes / hours': factors(factor),
      sent: sent.tries,
      'heard after': whole(sent.ms),
    });
  },

  /** The panel is killed: after it has booked something that the node did not hear of, and while it is booking. */
  killed: async () => {
    const bodies = [traffic(some(300, 1)), traffic(some(300, 2))];
    await report('/users/traffic?node_id=1', bodies[0] ?? '');
    await panel.kill();
    await panel.start();
    const again = await report('/users/traffic?node_id=1', bodies[0] ?? '');

    const locked = lock(some(1, 2)[0] ?? 1, 1500);
    await wait(100);
    const sending = report('/users/traffic?node_id=2', bodies[1] ?? '');
    await wait(1000);
    await panel.kill();
    await locked;
    await panel.start();
    const sent = await sending;
    const factor = await booked(bodies);
    const right = { 'booked once': isOnce(factor), 'the node heard': again.heard && sent.heard };
    say('killed', right, {
      'booked in customers / nodes / hours': factors(factor),
      'sent the second time': sent.tries,
    });
  },
};

const names = process.argv.slice(2);
try {
  await sql`
    INSERT INTO user (id, email, pass, method, port, class_expire, passwd, uuid, api_token)
    SELECT seq, CONCAT(seq, '@example.com'), 'p', 'm', seq, '2100-01-01', CONCAT('passwd-', seq), UUID(), CONCAT('token-', seq)
    FROM ${sql.raw(`seq_1_to_${customers}`)}
  `.execute(db);
  await sql`INSERT INTO node (id, name, password) SELECT seq, 'n', seq FROM ${sql.raw(`seq_1_to_${nodes}`)}`.execute(
    db,
  );
  await db.updateTable('config').set({ value: '0' }).where('item', '=', 'enable_rate_limit').execute();
  await db.deleteFrom('config').where('item', '=', 'traffic_log').execute();
  await db.insertInto('config').values({ item: 'traffic_log', value: '1', type: 'bool' }).execute();

  for (const name of names.length > 0 ? names : Object.keys(plays)) {
    const play = plays[name];
    if (!play) throw new Error(`there is no play ${name}, only ${Object.keys(plays).join(', ')}`);
    await db.updateTable('user').set({ u: 0n, d: 0n, transfer_total: 0n, transfer_today: 0n }).execute();
    await db.updateTable('node').set({ node_bandwidth: 0n }).execute();
    await db.deleteFrom('hourly_usage').execute();
    // some plays send the same as the one before
    await db.deleteFrom('node_report').execute();
    // a new one each time, so that the memory is that of this play
    await panel.start();
    await play();
    await panel.kill();
  }
} finally {
  await panel.kill();
  await database.close();
  await drop();
}
