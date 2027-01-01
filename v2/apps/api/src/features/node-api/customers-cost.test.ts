import { AsyncLocalStorage, createHook } from 'node:async_hooks';
import { testDatabase } from '@panel/db/testing';
import { beforeAll, beforeEach, expect, test } from 'vitest';
import { watched } from '../../testing/database.ts';
import { testApp, testConfig } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

/*
 * What the list of customers may cost. All nodes ask within the same few seconds, and one program answers them, so a
 * list that is only a little dearer can mean that the last nodes give up. The clock is no help to notice that, because
 * the machine that runs the tests is often busy. So this counts what does not depend on it: statements, timers, and
 * processor time in comparison with work that is always the same.
 */

const customers = 5000;
const nodes = 60;

const { database } = await testDatabase();
const db = database.unit();

/** The statements that were sent. */
const sent: string[] = [];
/** Told about each statement at the moment when it is sent. */
let note: ((what: string) => void) | undefined;
/** What has to happen before the database's answer to a statement is given out. */
let hold: ((what: string) => Promise<void> | void) | undefined;
const panel = testApp({
  features: [nodeApi],
  config: testConfig({ PANEL_NODE_KEY: 'the-node-key-of-the-tests' }),
  database: watched(database, {
    sent: (what) => {
      sent.push(what);
      note?.(what);
    },
    answered: (what) => hold?.(what),
  }),
});
const now = panel.clock.now().getTime() / 1000;

async function ask(id: number): Promise<string> {
  const response = await panel.app.request(`/mod_mu/users?key=the-node-key-of-the-tests&node_id=${id}`, {
    headers: { host: 'panel.example.com' },
  });
  expect(response.status).toBe(200);
  return response.text();
}
const askTogether = (count: number): Promise<string[]> =>
  Promise.all(Array.from({ length: count }, (_, index) => ask(index + 1)));

beforeAll(async () => {
  // these need Redis, and are not what this is about
  await db.updateTable('config').set({ value: '0' }).where('item', '=', 'enable_rate_limit').execute();
  await db.deleteFrom('node').execute();
  await db.deleteFrom('user').execute();
  await db
    .insertInto('node')
    .values(
      Array.from({ length: nodes }, (_, index) => ({
        id: BigInt(index + 1),
        name: `n${index}`,
        password: `n${index}`,
        sort: [1, 2, 11, 14, 15][index % 5] ?? 0,
        // each has a class of its own, so that none of them can share the whole list with another
        node_class: index,
      })),
    )
    .execute();
  for (let from = 1; from <= customers; from += 1000) {
    const ids = Array.from({ length: 1000 }, (_, index) => from + index);
    await db
      .insertInto('user')
      .values(
        ids.map((id) => ({
          id: BigInt(id),
          email: `${id}@example.com`,
          pass: 'p',
          passwd: `passwd-${id}`,
          uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
          api_token: `token-${id}`,
          port: 10_000 + id,
          class: nodes,
          class_expire: '2099-01-01 00:00:00',
          transfer_enable: 100_000_000_000n,
          u: BigInt(id) * 1_000_000n,
          node_iplimit: id % 3,
        })),
      )
      .execute();
    await db
      .insertInto('online_log')
      .values(
        [0, 1].flatMap((which) =>
          ids.map((id) => ({
            user_id: BigInt(id),
            ip: which === 0 ? `239.${id % 200}.${id % 250}.1` : `3fff:${id.toString(16)}::1`,
            node_id: 1,
            first_time: 1,
            last_time: now - 30,
          })),
        ),
      )
      .execute();
  }
  // opens all connections
  await askTogether(12);
});
beforeEach(() => {
  sent.length = 0;
});

test('however many nodes ask at once, the customers are read twice at most', async () => {
  // at once: the last node asks before the first reading is done, however slow the machine is
  const everybody = Promise.withResolvers<undefined>();
  let alive = 0;
  hold = async (what) => {
    if (what === 'Update node' && ++alive === nodes) setImmediate(everybody.resolve, undefined);
    if (what === 'Select user') await everybody.promise;
  };
  await askTogether(nodes);
  hold = undefined;
  const count = (what: string): number => sent.filter((one) => one === what).length;
  expect(count('Update node')).toBe(nodes);
  for (const table of ['user', 'online_log']) {
    expect(count(`Select ${table}`), table).toBeGreaterThan(0);
    expect(count(`Select ${table}`), table).toBeLessThanOrEqual(2);
  }
  // for each node the settings, the node and its sign of life, and the settings of each reading
  expect(sent.length).toBeLessThanOrEqual(3 * nodes + 2 * 3);
});

test('others have their turns while the rows of a reading are gone through, and while a list is written', async () => {
  let turns = 0;
  let counting = true;
  const count = (): void => {
    turns++;
    if (counting) setImmediate(count);
  };
  /** How many turns there had been when the rows of a table arrived, and when they were asked for. */
  const [came, asked] = [new Map<string, number>(), new Map<string, number>()];
  hold = (what) => void came.set(what, turns);
  note = (what) => void asked.set(what, turns);
  setImmediate(count);
  await ask(1);
  counting = false;
  hold = note = undefined;
  const turnAt = (when: ReadonlyMap<string, number>, table: string): number => when.get(`Select ${table}`) ?? NaN;
  // Only while nobody waits for the database: others have their turns then in any case. 500 rows in one go, so 5,000
  // customers have 9 breaks
  expect(turnAt(asked, 'online_log') - turnAt(came, 'user')).toBeGreaterThanOrEqual(9);
  // and then 10,000 addresses 19, the customers 9 when they are chosen, and those who are let in 6 when they are written
  expect(turns - turnAt(came, 'online_log')).toBeGreaterThanOrEqual(19 + 9 + 6);
});

test('a list waits for the database and for nothing else', async () => {
  // A timer that is set is no waiting yet: the limit of the reading is one, and it is taken away when the reading is
  // done. Whoever waits goes on when a timer has run out. So no timer that a list sets may do that.
  const inside = new AsyncLocalStorage<boolean>();
  const timers = new Set<number>();
  let ranOut = 0;
  const hook = createHook({
    init: (id, type) => {
      if (type === 'Timeout' && inside.getStore() === true) timers.add(id);
    },
    before: (id) => {
      if (timers.has(id)) ranOut++;
    },
  }).enable();
  try {
    await inside.run(true, () => ask(1));
  } finally {
    hook.disable();
  }
  // the limit is seen, so another timer would be too
  expect(timers.size).toBeGreaterThan(0);
  expect(ranOut).toBe(0);
});

/**
 * Processor time of this thread in milliseconds, the least of several tries, because whatever else runs on the machine
 * can only add to it. Each work is done several times in one try: the system counts this time in steps of 4 ms.
 */
async function costOf(tries: number, ...works: readonly (readonly [times: number, work: () => unknown])[]) {
  const least = works.map(() => Infinity);
  for (let round = 0; round < tries; round++) {
    for (const [index, [times, work]] of works.entries()) {
      const before = process.threadCpuUsage();
      for (let time = 0; time < times; time++) await work();
      const { user, system } = process.threadCpuUsage(before);
      least[index] = Math.min(least[index] ?? Infinity, (user + system) / 1000 / times);
    }
  }
  return least;
}

test('a list costs little processor time, and many at once not much more than one', async () => {
  const rows = Array.from({ length: customers }, (_, id) => ({
    id,
    passwd: `passwd-${id}`,
    uuid: `uuid-${id}`,
    port: id,
  }));
  /** Always the same, and of the same nature: short texts, small objects and JSON, for as many customers. */
  const yardstick = (): void => {
    for (let times = 0; times < 10; times++) JSON.parse(JSON.stringify(rows));
  };
  const [fixed = 0, one = 0] = await costOf(5, [3, yardstick], [3, () => ask(3)]);
  // 1.6 to 1.9 on the test machine and up to 2.2 on GitHub's; 2.6 before nodes shared their readings
  expect(one / fixed).toBeLessThan(2.35);
  const [many = 0] = await costOf(3, [1, () => askTogether(nodes)]);
  expect(many / one).toBeLessThan(11);
});
