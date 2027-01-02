import { systemClock } from '@panel/core';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { World } from '../testing/world.ts';

declare module 'vitest' {
  interface TaskMeta {
    /** How long the longest round worked, in milliseconds, of this program and while it waited for the database. */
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
    const took: number[] = [];
    const [worker] = world.workers;
    if (!worker) throw new Error('there is no worker');
    const minute = async (): Promise<void> => {
      for (let times = 0; times < 4; times++) {
        await world.pass(15, { works: false });
        took.push(await measure(() => worker.round()));
      }
    };
    await minute();
    // between two rounds of the watchers, which need 25 seconds of each minute
    await world.pass(30);
    // every second node, so that it is no matter of an entry: 250 faults at once
    world.path = ({ node }) => (node % 2 === 0 ? 'connection' : 'page');
    await minute();
    await minute();
    expect(await world.open()).toHaveLength(250);
    world.path = () => 'page';
    await minute();
    await minute();
    await minute();
    expect(await world.open()).toEqual([]);
    await worker.send();
    expect(world.heard()).toEqual(['250 个节点故障', '恢复：250 个节点']);
    task.meta.millisecondsOfRound = Math.round(Math.max(...took));
    expect(Math.max(...took)).toBeLessThan(1000);
  } finally {
    await world.end();
  }
}, 120_000);
