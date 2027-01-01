import { setImmediate } from 'node:timers/promises';
import { testDatabase } from '@panel/db/testing';
import { beforeEach, expect, test, vi } from 'vitest';
import { watched } from '../../testing/database.ts';
import { testApp, testConfig, testRedis } from '../../testing/harness.ts';
import { subscriptionMount } from './mount.ts';
import { addCustomer, addNode, setSetting } from './testing.ts';

const { database } = await testDatabase();
const redis = await testRedis();
const db = database.unit();
await addCustomer(db, 7);
await addNode(db, 'One');
await setSetting(db, 'enable_rate_limit', '0');
await setSetting(db, 'subscribe_log', '1');
beforeEach(async () => {
  await db.deleteFrom('subscribe_log').execute();
});
/** How many addresses or tokens have a count now. */
const counted = (what: 'address' | 'token'): Promise<unknown> =>
  redis.eval("return #redis.call('KEYS', KEYS[1] .. '*')", 1, `limit:subscription-${what}:`);
const rows = () => db.selectFrom('subscribe_log').select('id').execute();

/** What holds up those who come to it until the test lets them go. */
function barrier() {
  let isOpen = false;
  const held: (() => void)[] = [];
  return {
    pass: (): Promise<void> => (isOpen ? Promise.resolve() : new Promise((go) => void held.push(go))),
    open: (): void => {
      isOpen = true;
      for (const go of held) go();
    },
  };
}

interface Options {
  /** Told when the database has answered, such as `Select node`. The panel goes on when this is done. */
  readonly answered?: (what: string) => Promise<void> | void;
  readonly write?: () => void;
  /** Whether the format has a profile around the nodes, which is read after them. */
  readonly hasProfile?: boolean;
}
/** A panel with a line of its own, which says what it asked the database and how many files it has written. */
function program({ answered, write, hasProfile = false }: Options = {}) {
  const asked: string[] = [];
  let written = 0;
  const mount = subscriptionMount([
    {
      name: 'plain',
      contentType: 'text/x-plain',
      ...(hasProfile && { profile: 'clash' as const }),
      write: () => {
        written++;
        write?.();
        return 'the file';
      },
    },
  ]);
  const panel = testApp({
    features: [{ name: 'subscription', raw: [mount] }],
    config: testConfig(),
    redis,
    database: watched(database, { sent: (what) => void asked.push(what), ...(answered && { answered }) }),
  });
  return {
    asked,
    /** How often the database was asked this. */
    times: (what: string): number => asked.filter((one) => one === what).length,
    written: (): number => written,
    logged: panel.logged,
    ask: async (path = '/sub/token-7/plain', more: RequestInit = {}) => {
      const answer = await panel.app.request(path, { headers: { host: 'panel.example.com' }, ...more });
      return { status: answer.status, headers: [...answer.headers], body: await answer.text() };
    },
  };
}
const gone = { status: 499, headers: [], body: '' };
const busy = { status: 503, headers: [['retry-after', '5']], body: '' };
/** Somebody whom nobody knows never takes a place, and hears the same as everybody else once the line is full. */
const untilFull = (panel: ReturnType<typeof program>): Promise<void> =>
  expect.poll(() => panel.ask('/sub/token-of-nobody/plain'), { timeout: 10_000 }).toEqual(busy);

test.each(['Select config', 'Select link', 'Select node'])(
  'an app that hangs up while the database answers costs nothing more: %s',
  async (last) => {
    const app = new AbortController();
    const panel = program({
      answered: (what) => {
        if (what === last) app.abort();
      },
    });
    expect(await panel.ask(undefined, { signal: app.signal })).toEqual(gone);
    expect([panel.asked.at(-1), panel.times(last), panel.written()]).toEqual([last, 1, 0]);
    expect(await rows()).toEqual([]);
    expect(panel.logged()).toContain('"status":499');
    expect(panel.logged()).not.toContain('unexpected error');
  },
);

test('an app that hangs up while the profile is read gets no file made', async () => {
  const app = new AbortController();
  const panel = program({
    hasProfile: true,
    answered: (what) => {
      if (what === 'Select app_profile') app.abort();
    },
  });
  expect(await panel.ask(undefined, { signal: app.signal })).toEqual(gone);
  expect([panel.asked.at(-1), panel.written()]).toEqual(['Select app_profile', 0]);
});

test('an app that hangs up is not counted by the limits that come after that moment', async () => {
  await setSetting(db, 'enable_rate_limit', '1');
  const hangUpAfter = async (last: string) => {
    const app = new AbortController();
    const panel = program({
      answered: (what) => {
        if (what === last) app.abort();
      },
    });
    if (last === 'the first count') {
      const count = redis.eval.bind(redis);
      vi.spyOn(redis, 'eval').mockImplementationOnce(async (...given: unknown[]) => {
        const answer: unknown = await Reflect.apply(count, redis, given);
        app.abort();
        return answer;
      });
    }
    expect(await panel.ask(undefined, { signal: app.signal })).toEqual(gone);
    return [panel.asked.at(-1), await counted('address'), await counted('token')];
  };
  expect(await hangUpAfter('Select config')).toEqual(['Select config', 0, 0]);
  expect(await hangUpAfter('the first count')).toEqual(['Select config', 1, 0]);
  expect(await hangUpAfter('Select link')).toEqual(['Select link', 1, 0]);
  await setSetting(db, 'enable_rate_limit', '0');
});

test('an app that hangs up while its file is written gets no row in the log, and the next one does', async () => {
  const app = new AbortController();
  const panel = program({
    write: () => {
      app.abort();
    },
  });
  expect(await panel.ask(undefined, { signal: app.signal })).toEqual(gone);
  expect(await rows()).toEqual([]);
  expect((await panel.ask()).status).toBe(200);
  expect(await rows()).toHaveLength(1);
});

test('an app that hangs up while it waits leaves the line', async () => {
  const nodes = barrier();
  const panel = program({ answered: (what) => (what === 'Select node' ? nodes.pass() : undefined) });
  const first = [panel.ask(), panel.ask()];
  await expect.poll(() => panel.times('Select node')).toBe(2);
  const apps = Array.from({ length: 5 }, () => new AbortController());
  const waiting = apps.map(({ signal }) => panel.ask(undefined, { signal }));
  await expect.poll(() => panel.times('Select link')).toBe(7);
  for (let i = 0; i < 5; i++) await setImmediate();
  for (const [at, app] of apps.entries()) if (at !== 3) app.abort();
  // at once, while the two before them are still not done
  expect(await Promise.all(waiting.filter((_, at) => at !== 3))).toEqual([gone, gone, gone, gone]);
  nodes.open();
  expect((await Promise.all([...first, waiting[3]])).map((answer) => answer?.status)).toEqual([200, 200, 200]);
  expect([panel.times('Select node'), panel.written()]).toEqual([3, 3]);
  expect(await rows()).toHaveLength(3);
});

test('when 300 wait, the next one is sent away at once, whoever it is', async () => {
  const nodes = barrier();
  const panel = program({ answered: (what) => (what === 'Select node' ? nodes.pass() : undefined) });
  const last = new AbortController();
  const all = Array.from({ length: 301 }, () => panel.ask());
  // all of them are in the line before the one that is going to leave it
  await expect.poll(() => panel.times('Select link'), { timeout: 10_000 }).toBe(301);
  const leaves = panel.ask(undefined, { signal: last.signal });
  await untilFull(panel);

  const before = panel.asked.length;
  expect(await panel.ask()).toEqual(busy);
  expect(await panel.ask('/sub/token-of-nobody/plain')).toEqual(busy);
  expect(await panel.ask(undefined, { method: 'HEAD' })).toEqual(busy);
  expect(panel.asked).toHaveLength(before);
  // what never gets into the line is answered as ever
  expect((await panel.ask('/sub/token-7/nothing')).body).toContain('"ret":0');
  expect((await panel.ask('/sub/token-7')).status).toBe(404);
  expect(panel.logged()).toContain('"status":503');

  // as soon as one leaves, there is room for one
  last.abort();
  expect(await leaves).toEqual(gone);
  all.push(panel.ask());
  await untilFull(panel);
  expect(await panel.ask()).toEqual(busy);
  nodes.open();
  expect(new Set((await Promise.all(all)).map(({ status }) => status))).toEqual(new Set([200]));
  expect(panel.written()).toBe(302);
});

test('of those who come at the same moment, so many get a place, and the others are sent away', async () => {
  const nodes = barrier();
  const panel = program({ answered: (what) => (what === 'Select node' ? nodes.pass() : undefined) });
  const all = Array.from({ length: 310 }, () => panel.ask());
  const sentAway: unknown[] = [];
  for (const one of all) void one.then((answer) => answer.status === 503 && sentAway.push(answer));
  await expect.poll(() => sentAway.length, { timeout: 10_000 }).toBe(8);
  nodes.open();
  await Promise.all(all);
  expect(sentAway).toEqual(Array.from({ length: 8 }, () => busy));
  expect(panel.written()).toBe(302);
});
