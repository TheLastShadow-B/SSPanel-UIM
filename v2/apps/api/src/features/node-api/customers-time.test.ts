import { expect, test } from 'vitest';
import { costBench, customers, nodes } from './cost-fixture.ts';

/*
 * The other half of customers-cost.test.ts: processor time, in comparison with work that is always the same. It is
 * apart because the tool of docs/mutation.md leaves it out: a change that makes a list a little dearer would be
 * noticed in one run and not in the next.
 */

const { ask, askTogether } = await costBench();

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
