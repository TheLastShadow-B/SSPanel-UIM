import { AsyncLocalStorage, createHook } from 'node:async_hooks';
import { expect, test } from 'vitest';
import { costBench, nodes } from './cost-fixture.ts';

/*
 * What the list of customers may cost. All nodes ask within the same few seconds, and one program answers them, so a
 * list that is only a little dearer can mean that the last nodes give up. The clock is no help to notice that, because
 * the machine that runs the tests is often busy. So this counts what does not depend on it: statements and timers.
 * customers-time.test.ts looks at the processor time.
 */

const { ask, askTogether, sent, watching } = await costBench();

test('however many nodes ask at once, the customers are read twice at most', async () => {
  // at once: the last node asks before the first reading is done, however slow the machine is
  const everybody = Promise.withResolvers<undefined>();
  let alive = 0;
  watching.hold = async (what) => {
    if (what === 'Update node' && ++alive === nodes) setImmediate(everybody.resolve, undefined);
    if (what === 'Select user') await everybody.promise;
  };
  await askTogether(nodes);
  watching.hold = undefined;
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
  watching.hold = (what) => void came.set(what, turns);
  watching.note = (what) => void asked.set(what, turns);
  setImmediate(count);
  await ask(1);
  counting = false;
  watching.hold = watching.note = undefined;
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
