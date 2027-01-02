import { expect, test } from 'vitest';
import type { Check, NotRun, Report } from './check.ts';
import { summary } from './print.ts';
import { runChecks, withNeeds, type Outcome } from './run.ts';

const good: Report = { passed: 2, total: 2, differences: [] };
const make = (name: string, result: Report | NotRun | Error, needs: string[] = []): Check => ({
  name,
  goal: `goal of ${name}`,
  needs,
  run: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)),
});
const run = (checks: Check[], places?: number): Promise<Outcome[]> =>
  runChecks(
    withNeeds(
      checks,
      checks.map(({ name }) => name),
    ),
    () => [],
    places,
  );
const states = (outcomes: Outcome[]): string[] => outcomes.map(({ check, state }) => `${check.name} ${state}`);

test('a check passes only when all of it passed and nothing is different', async () => {
  const outcomes = await run([
    make('all', good),
    make('part', { passed: 1, total: 2, differences: ['x'] }),
    make('silent', { passed: 1, total: 2, differences: [] }),
    make('odd', { passed: 2, total: 2, differences: ['x'] }),
  ]);
  expect(states(outcomes)).toEqual(['all passed', 'part failed', 'silent failed', 'odd failed']);
});

test('a check that did not do its work is never a pass', async () => {
  const outcomes = await run([
    make('empty', { passed: 0, total: 0, differences: [] }),
    make('refused', { notRun: 'no data' }),
    make('broken', new Error('boom')),
  ]);
  expect(states(outcomes)).toEqual(['empty not run', 'refused not run', 'broken not run']);
  expect(summary(outcomes).join('\n')).toContain('boom');
});

test('a check waits for those it needs, and does not run when one did not pass', async () => {
  const bad = make('bad', { passed: 0, total: 1, differences: ['x'] });
  const outcomes = await run([make('third', good, ['second']), make('second', good, ['bad']), bad, make('free', good)]);
  expect(states(outcomes)).toEqual(['bad failed', 'second not run', 'third not run', 'free passed']);
});

test('checks that do not need each other run at the same time', async () => {
  const both = Promise.withResolvers<Report>();
  const waits: Check = { ...make('a', good), run: () => both.promise };
  const frees: Check = {
    ...make('b', good),
    run: () => {
      both.resolve(good);
      return Promise.resolve(good);
    },
  };
  expect(states(await run([waits, frees]))).toEqual(['a passed', 'b passed']);
});

test('a need that does not exist, or goes in a circle, is an error', () => {
  expect(() => withNeeds([make('a', good, ['b'])], ['a'])).toThrow('no check "b"');
  expect(() => withNeeds([make('a', good, ['b']), make('b', good, ['a'])], ['a'])).toThrow('need each other');
});

test('the summary stays at about 40 lines however much is wrong', async () => {
  const many = Array.from({ length: 500 }, (_, index) => `difference ${index} ${'long '.repeat(100)}`);
  const checks = Array.from({ length: 6 }, (_, index) =>
    make(`check-${index}`, { passed: 0, total: 500, differences: many }),
  );
  const lines = summary(await run(checks));
  expect(lines.length).toBeLessThanOrEqual(40);
  expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(202);
  expect(lines.at(-1)).toContain('v2/.out/check-5.txt');
});

test('only three heavy checks run at once, those that others need first, and the light ones do not wait', async () => {
  const started: string[] = [];
  let [now, most] = [0, 0];
  const watch = (name: string, needs: string[], heavy: boolean): Check => ({
    ...make(name, good, needs),
    ...(heavy && { heavy }),
    run: async () => {
      started.push(name);
      if (heavy) most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (heavy) now--;
      return good;
    },
  });
  const heavy = ['a', 'b', 'c', 'd', 'last'].map((name) => watch(name, name === 'last' ? ['base'] : [], true));
  const all = [...heavy, watch('base', [], true), watch('light', [], false)];
  await run(all, 1);
  expect(most).toBe(1);
  started.length = 0;
  const outcomes = await run(all);
  expect(most).toBe(3);
  expect(started[0]).toBe('base');
  expect(started.indexOf('light')).toBeLessThan(started.indexOf('c'));
  expect(outcomes.map(({ check }) => check.name)).toEqual(['a', 'b', 'c', 'd', 'base', 'last', 'light']);
});
