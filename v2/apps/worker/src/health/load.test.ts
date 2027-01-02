import { systemClock } from '@panel/core';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { World } from '../testing/world.ts';

declare module 'vitest' {
  interface TaskMeta {
    /** How long the longest round took, in milliseconds, with everything that the database did for it. */
    millisecondsOfRound?: number;
  }
}

const { database } = await testDatabase();

/** How long something takes by the clock of the machine. */
async function measure(work: () => Promise<void>): Promise<number> {
  const before = systemClock.now().getTime();
  await work();
  return systemClock.now().getTime() - before;
}

test('500 nodes and 4 watchers: a round takes less than a second, also when everything breaks at once', async ({
  task,
}) => {
  const world = await World.begin(database);
  try {
    await world.addWatchers(...[1, 2, 3, 4].map((id) => ({ id, name: `观察点 ${id}`, inChina: id % 2 === 1 })));
    const entries = ['192.0.2.1', '192.0.2.2', '192.0.2.3', '192.0.2.4'];
    await world.addNodes(
      ...Array.from({ length: 500 }, (_, index) => ({ id: index + 1, name: `节点 ${index + 1}`, entries })),
    );
    await world.pass(60);
    const [worker] = world.workers;
    if (!worker) throw new Error('there is no worker');
    let took: number[] = [];
    const minute = async (): Promise<void> => {
      for (let times = 0; times < 4; times++) {
        await world.pass(15, { works: false });
        took.push(await measure(() => worker.round()));
        await worker.send();
      }
    };
    await minute();
    // it happens between two rounds of the watchers, which are through with everything after half of each
    await world.pass(15);
    // The machine does other things at the same time, so everything may break three times until it was fast enough once.
    const longest: number[] = [];
    while (longest.length < 3 && !(Math.min(...longest) < 1000)) {
      took = [];
      // every second node, so that it is no matter of an entry: 250 faults at once
      world.path = ({ node }) => (node % 2 === 0 ? 'connection' : 'page');
      await minute();
      expect(await world.open()).toHaveLength(250);
      world.path = () => 'page';
      await minute();
      await minute();
      expect(await world.open()).toEqual([]);
      expect(world.heard()).toEqual(['250 个节点故障', '恢复：250 个节点']);
      longest.push(Math.max(...took));
    }
    task.meta.millisecondsOfRound = Math.min(...longest);
    expect(Math.min(...longest)).toBeLessThan(1000);
  } finally {
    await world.end();
  }
}, 300_000);
