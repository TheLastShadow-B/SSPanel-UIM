import { healthTimes } from '@panel/core';
import { sql, type RawBuilder } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { token } from '../testing/telegram.ts';
import { World, type Path } from '../testing/world.ts';

declare module 'vitest' {
  interface TaskMeta {
    /** The longest time from the first connection that failed to the message, in seconds of the panel's clock. */
    secondsToMessage?: number;
    /** The longest time from the death of a node to the message. */
    secondsFromDeath?: number;
  }
}

// hours of the panel pass in some of them, and the machine has other things to do as well
vi.setConfig({ testTimeout: 60_000 });

const { database } = await testDatabase();
let world: World;

const [shanghai, tokyo] = [1, 2];
const entries = ['192.0.2.1', '192.0.2.2', '192.0.2.3', '192.0.2.4'];
const own = (id: number): string => `192.0.2.${100 + id}`;

/** A panel with so many nodes, each with an address of its own, and two watchers, that has been running for a while. */
async function begin(nodes: number, through: (id: number) => readonly string[] = (id) => [own(id)]): Promise<void> {
  world = await World.begin(database);
  await world.addWatchers({ id: shanghai, name: '上海', inChina: true }, { id: tokyo, name: '东京', inChina: false });
  await world.addNodes(
    ...Array.from({ length: nodes }, (_, index) => ({
      id: index + 1,
      name: `节点 ${index + 1}`,
      entries: through(index + 1),
    })),
  );
  await world.pass(240);
  expect(world.heard()).toEqual([]);
  expect(await world.faults()).toEqual([]);
}

const broken =
  (...nodes: readonly number[]): Path =>
  ({ node }) =>
    nodes.includes(node) ? 'name' : 'page';
const works: Path = () => 'page';

afterEach(async () => {
  expect(world.logged).not.toContain(token);
  await world.end();
});

describe('a node dies', () => {
  beforeEach(() => begin(5));

  test('for all watchers: one message that names the node', async () => {
    world.path = broken(2);
    await world.pass(600);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    expect(await world.open()).toEqual(['node/node:2']);
  });

  test('for the watcher in China: the way from China', async () => {
    world.path = ({ watcher, node }) => (node === 2 && watcher === shanghai ? 'name' : 'page');
    await world.pass(600);
    expect(world.heard()).toEqual(['国内连不上节点：节点 2']);
    expect(await world.open()).toEqual(['china/node:2']);
  });

  test('for the watcher outside of China: the way from there', async () => {
    world.path = ({ watcher, node }) => (node === 2 && watcher === tokyo ? 'name' : 'page');
    await world.pass(600);
    expect(world.heard()).toEqual(['国外观察点连不上节点：节点 2']);
    expect(await world.open()).toEqual(['watcher/node:2']);
  });

  test('three failures in a row are a fault, and two are not', async () => {
    const left = new Map<number, number>();
    const failing =
      (times: number): Path =>
      ({ watcher, node }) => {
        if (node !== 2) return 'page';
        const more = left.get(watcher) ?? times;
        left.set(watcher, more - 1);
        return more > 0 ? 'name' : 'page';
      };
    world.path = failing(2);
    await world.pass(300);
    expect(world.firstFailure).toBeDefined();
    expect(await world.faults()).toEqual([]);

    left.clear();
    world.path = failing(3);
    await world.pass(300);
    expect(await world.faults()).toMatchObject([{ place: 'node', subject: 'node:2', end_reason: 'over' }]);
    expect(world.heard()).toEqual(['节点故障：节点 2', '恢复：节点 2']);
  });

  test('that is told and then forgotten by nobody: a reminder after 30 minutes, and the next 6 hours later', async () => {
    world.path = broken(2);
    await world.pass(120);
    const [first] = world.telegram.arrived;
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    await world.pass(1680);
    expect(world.heard()).toEqual([]);
    await world.pass(60);
    expect(world.heard()).toEqual(['仍未恢复：节点 2']);
    expect(world.telegram.arrived.at(-1)?.replyTo).toBe(first?.id);
    await world.pass(1800);
    expect(world.heard()).toEqual([]);
  });
});

test('whenever a node dies, the message comes within 90 seconds of the first connection that fails', async ({
  task,
}) => {
  await begin(13);
  const took: number[] = [];
  const dead: number[] = [];
  // each one dies 5 seconds later in the minute of the watchers than the one before it
  for (let node = 1; node <= 12; node++) {
    dead.push(node);
    world.path = broken(...dead);
    // those that are dead already fail too, so only the new one is looked at
    const path = world.path;
    const failed: number[] = [];
    world.path = (way) => {
      if (way.node === node) failed.push(world.now);
      return path(way);
    };
    await world.pass(125);
    const message = world.telegram.arrived.at(-1);
    expect(message?.text).toContain(`节点 ${node}`);
    took.push((message?.at ?? Infinity) - (failed[0] ?? 0));
  }
  expect(world.telegram.arrived).toHaveLength(12);
  task.meta.secondsToMessage = Math.max(...took);
  expect(Math.max(...took)).toBeLessThanOrEqual(90);
});

describe('a node dies just after a good try, and every try takes as long as it may: told within 90 seconds of its death', () => {
  /**
   * Lets one node after the other die, each at another moment in the round of the worker. Returns the longest time.
   * `path`: of everything else. `from`: the watcher for which they die, or else all.
   */
  async function measure(path: Path = works, from?: number): Promise<number> {
    // both watchers test a node in the same second, so nobody notices before the round comes again
    world.apart = 0;
    world.failureTakes = healthTimes.attempt;
    const dead = new Set<number>();
    world.path = (way) => (dead.has(way.node) && (from === undefined || from === way.watcher) ? 'name' : path(way));
    await world.pass(60);
    const took: number[] = [];
    for (let node = 1; node <= 15; node++) {
      do await world.pass(1);
      while (world.lastGood.get(node) !== world.now);
      const death = world.now;
      dead.add(node);
      await world.pass(115);
      const message = world.telegram.arrived.at(-1);
      expect(message?.text).toContain(`节点 ${node}`);
      took.push((message?.at ?? Infinity) - death);
    }
    expect(world.telegram.arrived).toHaveLength(15);
    expect(await world.faults()).toHaveLength(15);
    return Math.max(...took);
  }

  test('with an address of its own', async ({ task }) => {
    await begin(16);
    task.meta.secondsFromDeath = await measure();
    expect(task.meta.secondsFromDeath).toBeLessThanOrEqual(90);
  });

  test('behind entries that others use too', async ({ task }) => {
    await begin(20, () => entries);
    task.meta.secondsFromDeath = await measure();
    expect(task.meta.secondsFromDeath).toBeLessThanOrEqual(90);
  });

  test.for<readonly [string, number | undefined]>([
    ['for all watchers', undefined],
    ['for the one in China', shanghai],
    ['for the one outside of China', tokyo],
  ])('%s, while something else fails again and again, and is never certain', async ([, from], { task }) => {
    await begin(30);
    // Two tries fail, and the third one works. One node is the first of a round and the other one the last, so there is
    // always something to wait for.
    const tries = new Map<string, number>();
    const longest = await measure(({ watcher, node }) => {
      if (node !== 16 && node !== 30) return 'page';
      const way = `${watcher} ${node}`;
      const count = (tries.get(way) ?? 0) + 1;
      tries.set(way, count);
      return count % 3 === 0 ? 'page' : 'name';
    }, from);
    task.meta.secondsFromDeath = longest;
    expect(longest).toBeLessThanOrEqual(90);
  });
});

describe('an entry', () => {
  beforeEach(() => begin(10, () => entries));

  test('one of four dies under ten nodes: one message, and ten nodes are affected', async () => {
    world.path = ({ entry }) => (entry === '192.0.2.3' ? 'name' : 'page');
    await world.pass(600);
    expect(world.heard()).toEqual(['入口故障：192.0.2.3']);
    expect(world.telegram.arrived[0]?.text).toContain('10 个节点');
    expect(await world.faults()).toHaveLength(1);
    expect(await world.affected('entry:192.0.2.3')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    world.path = works;
    await world.pass(180);
    expect(world.heard()).toEqual(['恢复：192.0.2.3']);
  });

  test('a node dies behind it: the node, and no entry', async () => {
    world.path = broken(4);
    await world.pass(300);
    expect(world.heard()).toEqual(['节点故障：节点 4']);
  });

  test('all of them die: one message for all nodes', async () => {
    world.path = ({ node }) => (node <= 9 ? 'name' : 'page');
    await world.pass(300);
    expect(world.heard()).toEqual(['9 个节点故障']);
    expect(world.telegram.arrived[0]?.text).toContain('节点 9');
    world.path = ({ node }) => (node <= 3 ? 'name' : 'page');
    await world.pass(180);
    expect(world.heard()).toEqual(['恢复：6 个节点']);
    expect(world.telegram.arrived[1]?.replyTo).toBe(1);
    expect(world.telegram.arrived[1]?.text).toContain('还没有恢复：节点 1、节点 2、节点 3');
  });

  test('it can no longer be reached from China: the way from China, once', async () => {
    world.path = ({ entry, watcher }) => (entry === '192.0.2.3' && watcher === shanghai ? 'name' : 'page');
    await world.pass(300);
    expect(world.heard()).toEqual(['国内连不上入口：192.0.2.3']);
  });
});

describe('silence', () => {
  beforeEach(() => begin(4));

  test('of one watcher: a fault of the watcher, and no node is broken', async () => {
    world.watcher(shanghai).silent = true;
    await world.pass(600);
    expect(world.heard()).toEqual(['观察点没有消息：上海']);
    expect(await world.open()).toEqual(['watcher/watcher:1']);
    world.watcher(shanghai).silent = false;
    await world.pass(180);
    expect(world.heard()).toEqual(['恢复：上海']);
  });

  test('of all watchers: one message, and the nodes are neither broken nor fine', async () => {
    world.path = broken(2);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    for (const id of [shanghai, tokyo]) world.watcher(id).silent = true;
    world.path = works;
    await world.pass(300);
    expect(world.heard()).toEqual(['2 个观察点没有消息']);
    // nobody has seen that node 2 works again
    expect(await world.open()).toEqual(['node/node:2', 'watcher/watcher:1', 'watcher/watcher:2']);
    expect(world.telegram.arrived.at(-1)?.text).toContain('节点状态不明');
    await world.pass(1800);
    expect(world.heard()).toContain('仍未恢复：节点 2');
    expect(world.telegram.arrived.find(({ text }) => text.startsWith('仍未恢复：节点 2'))?.text).toContain('状态不明');
  });

  test('a watcher from which everything fails is the fault, and no node is', async () => {
    world.path = ({ watcher }) => (watcher === shanghai ? 'nothing' : 'page');
    await world.pass(600);
    expect(world.heard()).toEqual(['观察点连不上任何节点：上海']);
    // there is no other one in China that could tell
    expect(world.telegram.arrived[0]?.text).toContain('也可能是所有节点在国内都被封');
    expect(await world.open()).toEqual(['watcher/watcher:1']);
    // and no node is blamed while it comes round to them again
    world.path = works;
    await world.pass(240);
    expect(world.heard()).toEqual(['恢复：上海']);
    expect(await world.faults()).toHaveLength(1);
  });
});

describe('a watcher that speaks and tests nothing', () => {
  beforeEach(() => begin(4));

  test('all of them: one message, and it is over only when a connection works', async () => {
    for (const id of [shanghai, tokyo]) world.watcher(id).idle = true;
    world.path = broken(2);
    await world.pass(600);
    expect(world.heard()).toEqual(['2 个观察点没有测试任何节点']);
    expect(world.telegram.arrived[0]?.text).toContain('节点状态不明');
    expect(await world.open()).toEqual(['watcher/watcher:1', 'watcher/watcher:2']);
    for (const id of [shanghai, tokyo]) world.watcher(id).idle = false;
    world.path = works;
    await world.pass(180);
    expect(world.heard()).toEqual(['恢复：2 个观察点']);
  });

  test('after everything failed from there: that is not over by speaking', async () => {
    world.path = ({ watcher }) => (watcher === shanghai ? 'nothing' : 'page');
    await world.pass(120);
    expect(world.heard()).toEqual(['观察点连不上任何节点：上海']);
    world.watcher(shanghai).idle = true;
    await world.pass(900);
    expect(world.heard()).toEqual([]);
    expect(await world.open()).toEqual(['watcher/watcher:1']);
  });

  test('a new one may take its time before its first result', async () => {
    await world.addWatchers({ id: 3, name: '广州', inChina: true });
    world.watcher(3).idle = true;
    await world.pass(150);
    world.watcher(3).idle = false;
    await world.pass(300);
    expect(await world.faults()).toEqual([]);
  });
});

describe('a watcher that is switched off', () => {
  const day = 86_400;
  beforeEach(() => begin(4));
  /** Lets so much time pass that nobody has to watch. */
  const wait = async (seconds: number): Promise<void> => {
    world.clock.advance((seconds - 300) * 1000);
    await world.pass(300);
  };

  test('the last one: told once, also hours later, and that nobody tests the nodes', async () => {
    await world.switchOff(tokyo, 10 * day);
    await world.pass(120);
    expect(world.heard()).toEqual([]);
    await world.switchOff(shanghai, 10 * day);
    world.path = broken(2);
    await world.pass(4000);
    expect(world.heard()).toEqual(['所有观察点都已停用']);
    expect(world.telegram.arrived[0]?.text).toContain('没有人测试节点');
    expect(await world.open()).toEqual(['watcher/watchers:all']);
  });

  test('the last one in China: told once, and what it means', async () => {
    await world.switchOff(shanghai, 10 * day);
    await world.pass(600);
    expect(world.heard()).toEqual(['国内的观察点都已停用']);
    expect(await world.open()).toEqual(['watcher/watchers:china']);
  });

  test('that ends by itself: it is waited for again, and has three minutes to speak', async () => {
    await world.switchOff(shanghai, day);
    await world.switchOff(tokyo, day);
    await world.pass(60);
    expect(world.heard()).toEqual(['所有观察点都已停用']);
    world.watcher(tokyo).silent = false;
    await wait(day - 60);
    await world.pass(120);
    expect(world.heard()).toEqual(['恢复：又有观察点在测试节点']);
    await world.pass(300);
    expect(world.heard()).toEqual(['观察点没有消息：上海']);
    world.path = broken(2);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test('the database takes none that is switched off without an end, or for more than 30 days', async () => {
    const off = (from: number | null, until: number | null) =>
      world.db
        .updateTable('health_watcher')
        .set({ off_from: from, off_until: until })
        .where('id', '=', tokyo)
        .execute();
    await expect(off(world.now, null)).rejects.toMatchObject({ number: 4025 });
    await expect(off(null, world.now)).rejects.toMatchObject({ number: 4025 });
    await expect(off(world.now, world.now - 1)).rejects.toMatchObject({ number: 4025 });
    await expect(off(world.now, world.now + 30 * day + 1)).rejects.toMatchObject({ number: 4025 });
    await off(world.now, world.now + 30 * day);
  });
});

/** `ids`: which watchers there are of 上海 and 广州 in China, 东京 and 法兰克福. They test a node in this order. */
async function beginWith(...ids: readonly number[]): Promise<void> {
  const names = ['上海', '广州', '东京', '法兰克福'];
  world = await World.begin(database);
  await world.addWatchers(...ids.map((id) => ({ id, name: names[id - 1] ?? '', inChina: id <= 2 })));
  await world.addNodes(...[1, 2, 3, 4].map((id) => ({ id, name: `节点 ${id}`, entries: [own(id)] })));
  await world.pass(240);
}

describe('a node that fails from one of three watchers in every other round', () => {
  const isBad = (): boolean => Math.floor(world.now / healthTimes.round) % 2 === 0;

  test.each([1, 3, 4])(
    'number %i of 上海, 东京 and 法兰克福: one fault that goes on, in the right place',
    async (failing) => {
      await beginWith(1, 3, 4);
      world.path = ({ watcher, node }) => (watcher === failing && node === 2 && isBad() ? 'name' : 'page');
      await world.pass(1200);
      const place = failing === 1 ? 'china' : 'watcher';
      expect(world.heard()).toEqual([failing === 1 ? '国内连不上节点：节点 2' : '国外观察点连不上节点：节点 2']);
      expect(await world.faults()).toMatchObject([{ place, subject: 'node:2', ended_at: null }]);
    },
  );

  test.each([1, 3])('for three minutes, number %i: the fault began when it failed first', async (failing) => {
    await beginWith(1, 3, 4);
    world.path = ({ watcher, node }) => (watcher === failing && node === 2 && isBad() ? 'name' : 'page');
    world.forgetFailures();
    await world.pass(180);
    world.path = works;
    await world.pass(180);
    const [fault, ...others] = await world.faults();
    expect(others).toEqual([]);
    expect(fault).toMatchObject({ subject: 'node:2', end_reason: 'over', began_at: world.firstFailure });
    expect((fault?.ended_at ?? 0) - (fault?.began_at ?? 0)).toBeGreaterThan(120);
  });

  test.each([1, 2])('number %i of two in China: what the other one says does not end it', async (failing) => {
    await beginWith(1, 2, 3);
    world.path = ({ watcher, node }) => (watcher === failing && node === 2 && isBad() ? 'name' : 'page');
    await world.pass(1200);
    expect(world.heard()).toEqual(['国内连不上节点：节点 2']);
    expect(await world.open()).toEqual(['china/node:2']);
    world.path = works;
    await world.pass(120);
    expect(world.heard()).toEqual(['恢复：节点 2']);
  });
});

describe.each<[string, readonly number[], number, string]>([
  ['in China', [1, 2, 3], 2, 'china/node:2'],
  ['outside of China', [1, 3, 4], 4, 'watcher/node:2'],
])('a node fails from one of two watchers %s, and the other one gets through', (_, ids, seer, name) => {
  const fails: Path = ({ watcher, node }) => (watcher === seer && node === 2 ? 'name' : 'page');
  /** What was heard, but for the watcher itself. */
  const heardOfNodes = (): string[] => world.heard().filter((line) => line.includes('节点 2'));
  const fault = async () => {
    const found = (await world.faults()).filter(({ subject }) => subject === 'node:2');
    for (const { began_at, ended_at } of found) expect(ended_at ?? Infinity).toBeGreaterThanOrEqual(began_at);
    return found;
  };
  beforeEach(async () => {
    await beginWith(...ids);
    world.path = fails;
    await world.pass(120);
    expect(heardOfNodes()).toHaveLength(1);
    expect(await world.open()).toEqual([name]);
  });

  test.each([10, 40, 55])(
    'it works for %i s, and then the one that saw it falls silent: that is not enough to be over',
    async (seconds) => {
      world.path = works;
      await world.pass(seconds);
      world.watcher(seer).silent = true;
      await world.pass(1200);
      expect(heardOfNodes()).toEqual([]);
      // what was good before the silence does not count any more, and it takes a whole minute again
      world.watcher(seer).silent = false;
      await world.pass(55);
      expect(heardOfNodes()).toEqual([]);
      await world.pass(60);
      expect(heardOfNodes()).toEqual(['恢复：节点 2']);
    },
  );

  test('it works for half a minute, and then the one that saw it is switched off: the recovery is not confirmed', async () => {
    world.path = works;
    await world.pass(40);
    await world.switchOff(seer, 86_400);
    await world.pass(30);
    expect(heardOfNodes()).toEqual(['不再监测：节点 2']);
    expect(await fault()).toMatchObject([{ end_reason: 'not_watched' }]);
  });

  test('it works every other minute, and the one that saw it is silent in between: one fault that goes on', async () => {
    world.path = (way) => (Math.floor(world.now / 60) % 2 === 0 ? fails(way) : 'page');
    for (let times = 0; times < 3; times++) {
      await world.pass(210);
      world.watcher(seer).silent = true;
      await world.pass(240);
      world.watcher(seer).silent = false;
    }
    expect(heardOfNodes()).toEqual([]);
    expect(await fault()).toMatchObject([{ ended_at: null, unstable: 0 }]);
  });

  test('the one that saw it falls silent: it stays open without a reminder, and after an hour nobody watches it', async () => {
    world.watcher(seer).silent = true;
    await world.pass(3500);
    expect(heardOfNodes()).toEqual([]);
    expect(await world.open()).toContain(name);
    await world.pass(200);
    expect(heardOfNodes()).toEqual(['不再监测：节点 2']);
    expect(world.telegram.arrived.at(-1)?.text).toContain('故障没有确认恢复');
    expect(world.telegram.arrived.at(-1)?.replyTo).toBe(1);
    expect(await fault()).toMatchObject([{ end_reason: 'not_watched' }]);
  });

  test('it speaks and tests nothing: the same', async () => {
    world.watcher(seer).idle = true;
    await world.pass(3500);
    expect(heardOfNodes()).toEqual([]);
    expect(await world.open()).toContain(name);
    await world.pass(200);
    expect(heardOfNodes()).toEqual(['不再监测：节点 2']);
  });

  test('it is switched off: nobody watches it any more, at once', async () => {
    await world.switchOff(seer, 86_400);
    await world.pass(30);
    expect(heardOfNodes()).toEqual(['不再监测：节点 2']);
    expect(world.telegram.arrived.at(-1)?.text).toContain('故障没有确认恢复');
    expect(await fault()).toMatchObject([{ end_reason: 'not_watched' }]);
    await world.pass(600);
    expect(heardOfNodes()).toEqual([]);
  });

  test('it falls silent, and is back when the node works: that is over as usual', async () => {
    world.watcher(seer).silent = true;
    await world.pass(1200);
    const back = world.now;
    world.watcher(seer).silent = false;
    world.path = works;
    await world.pass(150);
    expect(heardOfNodes()).toEqual(['恢复：节点 2']);
    const [one] = await fault();
    expect(one?.end_reason).toBe('over');
    expect(one?.ended_at).toBeGreaterThanOrEqual(back);
  });

  test('it falls silent and is back again and again, and the node still fails: one fault, and no word', async () => {
    for (let times = 0; times < 5; times++) {
      world.watcher(seer).silent = true;
      await world.pass(240);
      world.watcher(seer).silent = false;
      await world.pass(90);
    }
    expect(heardOfNodes()).toEqual([]);
    expect(await fault()).toMatchObject([{ ended_at: null, unstable: 0 }]);
  });
});

describe('a node fails from both watchers in China, and one of them falls silent', () => {
  const heardOfNodes = (): string[] => world.heard().filter((line) => line.includes('节点 2'));
  beforeEach(async () => {
    await beginWith(1, 2, 3);
    world.path = ({ watcher, node }) => (watcher <= 2 && node === 2 ? 'name' : 'page');
    await world.pass(120);
    expect(heardOfNodes()).toEqual(['国内连不上节点：节点 2']);
    world.watcher(2).silent = true;
    // it still fails from the other one, which does not make anybody forget the one that is silent
    await world.pass(600);
    world.path = ({ watcher, node }) => (watcher === 2 && node === 2 ? 'name' : 'page');
  });

  test('the other one gets through: that is not over, and it goes on when the first one is back and still fails', async () => {
    await world.pass(600);
    world.watcher(2).silent = false;
    await world.pass(240);
    expect(heardOfNodes()).toEqual([]);
    expect(await world.faults()).toMatchObject([{ place: 'china', ended_at: null }, { subject: 'watcher:2' }]);
    world.path = works;
    await world.pass(150);
    expect(heardOfNodes()).toEqual(['恢复：节点 2']);
  });

  test.each(['is not back after an hour', 'is switched off'])('and %s: the other one decides', async (how) => {
    if (how === 'is switched off') {
      await world.switchOff(2, 86_400);
      await world.pass(120);
    } else {
      await world.pass(2700);
      expect(heardOfNodes()).toEqual([]);
      await world.pass(500);
    }
    expect(heardOfNodes()).toEqual(['恢复：节点 2']);
  });
});

// nobody knows for three minutes that it is silent
test.each([0, 20])(
  'a node works again from one of the two watchers in China that saw it fail, and the other one has been silent for %i s: that is not over',
  async (seconds) => {
    await beginWith(1, 2, 3);
    world.path = ({ watcher, node }) => (watcher <= 2 && node === 2 ? 'name' : 'page');
    await world.pass(120);
    world.watcher(2).silent = true;
    await world.pass(seconds);
    world.path = works;
    await world.pass(900);
    expect(world.heard()).toEqual(['国内连不上节点：节点 2', '观察点没有消息：广州']);
    world.watcher(2).silent = false;
    await world.pass(150);
    expect(world.heard().sort()).toEqual(['恢复：广州', '恢复：节点 2']);
  },
);

test('a fault never ends before it began, and the database takes none that does', async () => {
  await begin(4);
  world.path = broken(2);
  await world.pass(120);
  const end = (at: number) =>
    world.db
      .updateTable('health_fault')
      .set({ ended_at: at, open_name: null, end_reason: 'over' })
      .where('subject', '=', 'node:2')
      .execute();
  const [fault] = await world.faults();
  const began = fault?.began_at ?? 0;
  await expect(end(began - 1)).rejects.toMatchObject({ number: 4025 });
  await end(began);
});

describe('a node dies just after one watcher has tested it, and not long after an earlier trouble', () => {
  /** Node 2 dies for everybody in the moment after this watcher got through to it. */
  const diesAfter = (watcher: number, before: Path = works): void => {
    let isDead = false;
    world.path = (way) => {
      const reached = isDead && way.node === 2 ? 'name' : before(way);
      if (way.node === 2 && way.watcher === watcher) isDead = true;
      return reached;
    };
  };
  const heardOfNodes = (): string[] => world.heard().filter((line) => line.includes('节点 2'));

  const orders: readonly [string, number, number][] = [
    ['上海, then 东京', 1, 3],
    ['东京, then 上海', 3, 1],
  ];
  const fromOne = (watcher: number): Path => {
    return (way) => (way.node === 2 && way.watcher === watcher ? 'name' : 'page');
  };

  test.each(orders)('it failed from one of them twice, and that was told: %s', async (_, first, second) => {
    await beginWith(first, second);
    for (let times = 0; times < 2; times++) {
      world.path = fromOne(second);
      await world.pass(90);
      world.path = works;
      await world.pass(150);
      expect(heardOfNodes()).toHaveLength(2);
      expect(await world.open()).toEqual([]);
    }
    diesAfter(first);
    await world.pass(150);
    expect(heardOfNodes()).toEqual(['节点故障：节点 2']);
  });

  test.each(orders)('it failed from one of them for moments, and nobody was told: %s', async (_, first, second) => {
    await beginWith(first, second);
    for (let times = 0; times < 3; times++) {
      // three failures, and it is good again before the other one comes round
      const from = world.now;
      world.path = (way) => (world.now - from < 29 ? fromOne(second)(way) : 'page');
      await world.pass(60);
    }
    await world.pass(60);
    expect(await world.open()).toEqual([]);
    world.heard();
    diesAfter(first);
    await world.pass(150);
    expect(heardOfNodes()).toEqual(['节点故障：节点 2']);
  });

  test.each([20, 45])(
    'it has worked for %i s, and its fault is not over yet: that goes on without a word',
    async (good) => {
      await beginWith(1, 3);
      world.path = broken(2);
      await world.pass(120);
      expect(heardOfNodes()).toEqual(['节点故障：节点 2']);
      world.path = works;
      await world.pass(good);
      diesAfter(1);
      await world.pass(600);
      expect(heardOfNodes()).toEqual([]);
      expect(await world.faults()).toMatchObject([{ place: 'node', ended_at: null }]);
    },
  );

  test('it failed from a watcher that is silent now: it is told in the right place, and not again', async () => {
    await beginWith(1, 3, 4);
    world.path = ({ watcher, node }) => (node === 2 && watcher === 1 ? 'name' : 'page');
    await world.pass(120);
    expect(heardOfNodes()).toEqual(['国内连不上节点：节点 2']);
    world.watcher(1).silent = true;
    await world.pass(400);
    diesAfter(3);
    await world.pass(150);
    expect(heardOfNodes()).toEqual(['节点故障：节点 2']);
    expect(await world.faults()).toMatchObject([
      { place: 'china', end_reason: 'taken_in' },
      { subject: 'watcher:1' },
      { place: 'node', ended_at: null },
    ]);
  });
});

describe('the rounds of the worker are too far apart', () => {
  beforeEach(() => begin(4));
  const deaf = 'nobody who falls silent would be noticed';

  test('silence cannot be judged: after five minutes the log says so loudly, and not in every round', async () => {
    world.node(3).mute = true;
    world.logged = '';
    for (let times = 0; times < 16; times++) {
      if (times === 4) expect(world.logged).not.toContain(deaf);
      await world.pass(75, { works: false });
      await world.work();
    }
    expect(world.logged.split(deaf)).toHaveLength(2);
    expect(world.logged.split('\n').find((line) => line.includes(deaf))).toContain('"level":50');
    await world.pass(300);
    expect(world.heard()).toEqual(['节点没有向面板报到：节点 3']);
  });

  test('a watcher that is still silent is not over because the worker was away', async () => {
    world.watcher(shanghai).silent = true;
    await world.pass(300);
    expect(world.heard()).toEqual(['观察点没有消息：上海']);
    await world.db.updateTable('health_fault').set({ unstable: 1 }).execute();
    await world.pass(3600);
    await world.pass(120, { works: false });
    await world.pass(600);
    expect(world.heard().filter((line) => !line.startsWith('仍未恢复'))).toEqual([]);
    expect(await world.open()).toEqual(['watcher/watcher:1']);
  });
});

describe('what the watchers fetch and where the nodes check in', () => {
  beforeEach(() => begin(4));

  test('a page is down: that is kept, and nobody is told, because every node works', async () => {
    world.pages = [false, true];
    await world.pass(300);
    expect(world.heard()).toEqual([]);
    expect(await world.open()).toEqual(['page/page:1']);
    world.pages = [true, true];
    const back = world.now;
    await world.pass(180);
    expect(await world.open()).toEqual([]);
    expect(world.heard()).toEqual([]);
    // every connection has worked for much longer, which says nothing about the page
    expect((await world.faults())[0]?.ended_at).toBeGreaterThanOrEqual(back);
  });

  test('a node works and does not check in: it does not reach the panel', async () => {
    world.node(3).mute = true;
    await world.pass(165);
    expect(world.heard()).toEqual([]);
    await world.pass(75);
    expect(world.heard()).toEqual(['节点没有向面板报到：节点 3']);
    expect(world.telegram.arrived[0]?.text).toContain('客户还能用');
    expect(await world.open()).toEqual(['panel/node:3']);
    world.node(3).mute = false;
    await world.pass(180);
    expect(world.heard()).toEqual(['恢复：节点 3']);
  });

  test('a node that is dead and does not check in is told about once', async () => {
    world.node(3).mute = true;
    world.path = broken(3);
    await world.pass(900);
    expect(world.heard()).toEqual(['节点故障：节点 3']);
    expect(await world.open()).toEqual(['node/node:3']);
  });

  test('nobody reaches the panel: one message, and no node is blamed when it is back', async () => {
    world.isPanelAway = true;
    await world.pass(420);
    expect(world.heard()).toEqual(['所有节点都没有向面板报到']);
    expect(await world.open()).toEqual(['panel/panel']);
    world.isPanelAway = false;
    await world.pass(600);
    expect(world.heard()).toEqual(['恢复：节点又能向面板报到']);
    expect(await world.faults()).toHaveLength(1);
  });
});

describe('the end of a fault', () => {
  beforeEach(() => begin(4));

  test('comes after two good rounds and not after one, answers the first message, and says how long it took', async () => {
    world.path = broken(2);
    await world.pass(300);
    world.path = works;
    // one good round of the watchers, and the round of the worker after it
    await world.pass(healthTimes.round);
    expect(await world.open()).toEqual(['node/node:2']);
    // two of them, and it has not worked for a minute yet
    await world.pass(healthTimes.round);
    expect(await world.open()).toEqual(['node/node:2']);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    await world.pass(healthTimes.round);
    expect(await world.open()).toEqual([]);
    expect(world.heard()).toEqual(['恢复：节点 2']);
    const [first, last] = world.telegram.arrived;
    expect(last?.replyTo).toBe(first?.id);
    expect(last?.text).toMatch(/共 5 分钟/);
  });

  test('a node that works every other round is one fault that goes on', async () => {
    world.path = ({ node }) => (node === 2 && Math.floor(world.now / healthTimes.round) % 2 === 0 ? 'name' : 'page');
    await world.pass(1200);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  // wherever the minutes begin, and however long it takes until a failure is known
  test.each([0, 7, 22, 37, 52].flatMap((later) => [0, healthTimes.attempt].map((takes) => [later, takes] as const)))(
    'a node that works every other minute is one fault that goes on: %i s later, and a failure takes %i s',
    async (later, takes) => {
      world.failureTakes = takes;
      world.path = ({ node }) => (node === 2 && Math.floor((world.now - later) / 60) % 2 === 0 ? 'name' : 'page');
      await world.pass(1200);
      expect(world.heard()).toEqual(['节点故障：节点 2']);
      world.path = works;
      await world.pass(150);
      expect(world.heard()).toEqual(['恢复：节点 2']);
    },
  );

  test('of one that comes and goes: three are told, then one message, and no more until an hour is quiet', async () => {
    const once = async (): Promise<void> => {
      world.path = broken(2);
      await world.pass(120);
      world.path = works;
      await world.pass(240);
    };
    for (let times = 0; times < 3; times++) await once();
    const single = ['节点故障：节点 2', '恢复：节点 2'];
    expect(world.heard()).toEqual([...single, ...single, ...single]);
    await once();
    expect(world.heard()).toEqual(['时好时坏：节点 2']);
    await once();
    await once();
    await world.pass(3000);
    expect(world.heard().filter((line) => !line.startsWith('仍未恢复'))).toEqual([]);
    expect(await world.open()).toEqual(['node/node:2']);
    await world.pass(660);
    expect(world.heard()).toEqual(['恢复稳定：节点 2']);
    expect(await world.faults()).toHaveLength(4);
  });
});

describe('what is not to be told', () => {
  beforeEach(() => begin(4));

  test('a muted node has a fault that is kept and not told, until the mute ends', async () => {
    await world.mute('node:2', 600);
    world.path = broken(2);
    await world.pass(590);
    expect(world.heard()).toEqual([]);
    expect(await world.open()).toEqual(['node/node:2']);
    await world.pass(30);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
  });

  test('a muted node is over before the mute ends: nothing is told at all', async () => {
    await world.mute('node:2', 600);
    world.path = broken(2);
    await world.pass(180);
    world.path = works;
    await world.pass(600);
    expect(world.heard()).toEqual([]);
    expect(await world.faults()).toMatchObject([{ end_reason: 'over', message_id: null }]);
  });

  test('a mute that begins after the message keeps the reminder away, and not the end', async () => {
    world.path = broken(2, 3);
    await world.pass(120);
    expect(world.heard()).toEqual(['2 个节点故障']);
    await world.mute('node:2', 3000);
    await world.mute('node:3', 3000);
    await world.pass(2400);
    expect(world.heard()).toEqual([]);
    world.path = broken(3);
    await world.pass(120);
    expect(world.heard()).toEqual(['恢复：节点 2']);
    expect(world.telegram.arrived.at(-1)?.replyTo).toBe(1);
    // and it may not come back before the mute is over
    world.path = broken(2, 3);
    await world.pass(240);
    expect(world.heard()).toEqual([]);
    await world.pass(300);
    expect(world.heard().sort()).toEqual(['仍未恢复：节点 3', '节点故障：节点 2']);
  });

  test('the database takes no mute without an end, and none that is longer than 30 days', async () => {
    const mute = (ends: RawBuilder<number>) =>
      world.db.insertInto('health_mute').values({ subject: 'node:2', begins_at: world.now, ends_at: ends }).execute();
    const after = (seconds: number) => sql<number>`${world.now + seconds}`;
    await expect(mute(sql`NULL`)).rejects.toMatchObject({ code: 'ER_BAD_NULL_ERROR' });
    await expect(mute(after(0))).rejects.toMatchObject({ number: 4025 });
    await expect(mute(after(30 * 86_400 + 1))).rejects.toMatchObject({ number: 4025 });
    await mute(after(30 * 86_400));
  });

  test('a node that is hidden while its fault is open: the fault ends, and is not called over', async () => {
    world.path = broken(2);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    await world.hide(2);
    await world.pass(600);
    expect(world.heard()).toEqual(['不再监测：节点 2']);
    expect(await world.faults()).toMatchObject([{ end_reason: 'hidden' }]);
  });

  test('a node that is deleted while its fault is open: the same, and its name is still known', async () => {
    world.path = broken(2);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    await world.delete(2);
    await world.pass(600);
    expect(world.heard()).toEqual(['不再监测：节点 2']);
    expect(await world.faults()).toMatchObject([{ end_reason: 'deleted' }]);
  });

  test('a watcher that is switched off while it says nothing: the same, and nobody waits for it any more', async () => {
    world.watcher(shanghai).silent = true;
    await world.pass(300);
    expect(world.heard()).toEqual(['观察点没有消息：上海']);
    await world.switchOff(shanghai, 86_400);
    await world.pass(300);
    expect(world.heard()).toEqual(['不再监测：上海', '国内的观察点都已停用']);
    expect(world.telegram.arrived.at(-2)?.text).toContain('观察点已停用或删除');
    expect(await world.open()).toEqual(['watcher/watchers:china']);
  });

  test('a node with markup, a link and a line break in its name is told as it is, in one line', async () => {
    const name = '<b>香港</b> [x](https://example.com) *_`\n恢复：全部 & {{1}}';
    await world.db.updateTable('node').set({ name }).where('id', '=', '2').execute();
    world.path = broken(2);
    await world.pass(120);
    expect(world.heard()).toEqual(['节点故障：<b>香港</b> [x](https://example.com) *_` 恢复：全部 & {{1}}']);
  });
});

test('a fault of a node that its entry explains is taken in by the one of the entry', async () => {
  // node 6 has only the entry that dies, and it is the first one of which that is known
  await begin(6, (id) => (id === 6 ? ['192.0.2.1'] : entries.slice(0, 2)));
  world.path = ({ node }) => (node === 6 ? 'name' : 'page');
  await world.pass(120);
  expect(world.heard()).toEqual(['节点故障：节点 6']);
  world.path = ({ entry }) => (entry === '192.0.2.1' ? 'name' : 'page');
  await world.pass(300);
  expect(world.heard()).toEqual(['入口故障：192.0.2.1']);
  expect(world.telegram.arrived[1]?.replyTo).toBe(1);
  expect(await world.faults()).toMatchObject([{ end_reason: 'taken_in' }, { place: 'entry', ended_at: null }]);
  expect(await world.affected('entry:192.0.2.1')).toEqual([1, 2, 3, 4, 5, 6]);
});

test('a message says how many customers used the node in the last hour, each of them once', async () => {
  await begin(4);
  const used = (user: number, node: number, ago: number, ip: string) => ({
    ...{ user_id: BigInt(user), node_id: node, ip },
    ...{ first_time: world.now - 9000, last_time: world.now - ago },
  });
  await world.db
    .insertInto('online_log')
    .values([
      used(1, 2, 60, '198.51.100.1'),
      used(1, 2, 90, '198.51.100.2'),
      used(2, 2, 3000, '198.51.100.3'),
      used(3, 2, 4000, '198.51.100.4'),
      used(4, 1, 60, '198.51.100.5'),
    ])
    .execute();
  world.path = broken(2);
  await world.pass(120);
  expect(world.telegram.arrived[0]?.text).toContain('最近一小时 2 位客户用过');
});

test('a message that still waits after 30 days is not thrown away', async () => {
  await begin(4);
  await world.telegram.close();
  world.path = broken(2);
  await world.pass(120);
  // an open fault would keep its message in any case
  world.path = works;
  await world.pass(120);
  expect(await world.open()).toEqual([]);
  world.clock.advance(31 * 86_400_000);
  // a worker tidies up when it begins
  world.addWorker();
  await world.pass(15);
  await world.telegram.listen();
  await world.pass(150);
  expect(world.heard()).toEqual(['节点故障：节点 2', '恢复：节点 2']);
});

test('results and sent messages go after 30 days, and faults stay', async () => {
  await begin(4);
  world.path = broken(2, 3);
  await world.pass(120);
  world.path = broken(3);
  await world.pass(180);
  expect(world.heard()).toEqual(['2 个节点故障', '恢复：节点 2']);
  world.clock.advance(31 * 86_400_000);
  world.nodes = [];
  world.watchers = [];
  // a worker tidies up when it begins
  world.addWorker();
  await world.pass(15);
  expect(await world.db.selectFrom('health_result').select('entry').execute()).toEqual([]);
  // what told of node 3 is still to be answered, and only the end of node 2 is not needed any more
  const messages = await world.db
    .selectFrom('health_message')
    .select(['kind'])
    .where('sent_at', 'is not', null)
    .execute();
  expect(messages.map(({ kind }) => kind)).toContain('begin');
  expect(messages.map(({ kind }) => kind)).not.toContain('end');
  expect(await world.faults()).toMatchObject([{ subject: 'node:2' }, { subject: 'node:3' }]);
});

describe('when the clock jumps', () => {
  beforeEach(() => begin(4));

  test('back an hour: nobody is blamed, and a node that dies afterwards is told about in time', async () => {
    world.clock.advance(-3_600_000);
    await world.pass(600);
    expect(world.heard()).toEqual([]);
    world.path = broken(2);
    world.node(3).mute = true;
    world.forgetFailures();
    await world.pass(240);
    expect(world.heard()).toEqual(['节点故障：节点 2', '节点没有向面板报到：节点 3']);
    const [message] = world.telegram.arrived;
    expect((message?.at ?? Infinity) - (world.firstFailure ?? 0)).toBeLessThanOrEqual(90);
  });

  test('back an hour while a fault is open: it goes on, and ends when the node works again', async () => {
    world.path = broken(2);
    await world.pass(120);
    world.clock.advance(-3_600_000);
    await world.pass(300);
    expect(world.heard()).toEqual(['节点故障：节点 2']);
    world.path = works;
    await world.pass(180);
    expect(world.heard()).toEqual(['恢复：节点 2']);
    expect(world.telegram.arrived[1]?.text).not.toMatch(/-\d/);
    const [fault] = await world.faults();
    expect(fault?.ended_at).toBeLessThanOrEqual(world.now);
    expect(fault?.ended_at).toBeGreaterThanOrEqual(fault?.began_at ?? Infinity);
  });

  test('of the API is ahead of the one of the worker: the log says so loudly, and no node is blamed', async () => {
    const words = 'the clocks of the API and the worker differ';
    world.checkInsAhead = 14;
    await world.pass(120);
    expect(world.logged).not.toContain(words);
    world.checkInsAhead = 25;
    await world.pass(1200);
    expect(world.logged.split(words)).toHaveLength(2);
    expect(world.logged.split('\n').find((line) => line.includes(words))).toContain('"level":50');
    expect(world.heard()).toEqual([]);
  });

  test('ahead an hour: nobody was silent for that long', async () => {
    world.clock.advance(3_600_000);
    await world.pass(600);
    expect(world.heard()).toEqual([]);
    expect(await world.faults()).toEqual([]);
  });
});
