import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadDataset, parseDataset } from '@panel/db/tools';
import { testDatabase } from '@panel/db/testing';
import { describe, expect, test } from 'vitest';
import { canaries, checksum, derivedKeys, holds, makeDataset, Random, themesOf, withoutCanary } from './index.ts';
import { plainPasswords } from './subscriptions/people.ts';

const { options } = await testDatabase();

const column = (dataset: ReturnType<typeof makeDataset>, table: string, name: string): readonly (string | null)[] => {
  const found = dataset.tables.find((one) => one.table === table);
  const at = found?.columns.indexOf(name) ?? -1;
  return (found?.rows ?? []).map((row) => row[at] ?? null);
};

test('one seed gives the same bytes every time, another seed gives others', () => {
  expect(checksum(makeDataset(1, 'small'))).toBe(checksum(makeDataset(1, 'small')));
  expect(checksum(makeDataset(1, 'small'))).not.toBe(checksum(makeDataset(2, 'small')));
});

test('the numbers from a seed never change, because recordings are made from them', () => {
  const numbers = new Random(1, 'an example');
  expect([numbers.next(), numbers.next(), numbers.whole(1, 100), numbers.hex(12)]).toEqual([
    1369065825,
    1194343354,
    99,
    'ddbbe273d09c',
  ]);
});

const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
describe.each(seeds.flatMap((seed) => (['small', 'targets', 'sub'] as const).map((size) => ({ seed, size }))))(
  '$size with the seed $seed',
  ({ seed, size }) => {
    const dataset = makeDataset(seed, size);

    test('nothing is missing', () => {
      expect(holds(dataset, size).filter(({ count }) => count === 0)).toEqual([]);
    });

    test('the database takes every value as it is', async () => {
      const { untouched } = await loadDataset(options, parseDataset(JSON.parse(JSON.stringify(dataset))));
      expect(untouched).toEqual([]);
    });
  },
);

test('the large one has 10,000 customers and fits too', async () => {
  const dataset = makeDataset(1, 'large');
  expect(column(dataset, 'user', 'id')).toHaveLength(10_000);
  const { rows } = await loadDataset(options, dataset);
  expect(rows).toBeGreaterThan(20_000);
});

test('every value of a secret column is a canary', () => {
  const datasets = [makeDataset(1, 'small'), makeDataset(1, 'sub')];
  for (const { where, text } of canaries) {
    const [table = '', name = ''] = where.split('.');
    // these two hold other things as well, and the last is a file of the reference panel
    if (where === 'node.custom_config' || where === 'config.value' || table === 'config') continue;
    const others = datasets
      .flatMap((dataset) => column(dataset, table, name))
      .filter((value) => !plainPasswords.has(value ?? '') && value?.includes(text) !== true);
    expect(others, where).toEqual([]);
  }
});

test('the keys worked out from a password are those that the old panel worked out', () => {
  // the lists of the nodes 2 and 21 to 25 have them
  const text = readFileSync(resolve(import.meta.dirname, '../../../recordings/mod_mu-read/users.txt'), 'utf8');
  const keys = derivedKeys(makeDataset(1, 'small'));
  const recorded = new Set([...text.matchAll(/"passwd":"([A-Za-z0-9+/]+=*)"/g)].map(([, key = '']) => key));
  expect(recorded.size).toBeGreaterThan(20);
  expect([...recorded].filter((key) => !keys.has(key))).toEqual([]);
});

test('a secret without a canary has a reason', () => {
  expect(withoutCanary.length).toBeGreaterThan(0);
  for (const { kind, where, why } of withoutCanary) expect([kind, where, why]).not.toContain('');
});

test('the themes with options that are left out have no others', () => {
  // the base of an option must not have the option itself: its node "is not there" would have it
  const leftOut = themesOf(1).find(({ name }) => name === 'left-out');
  expect(leftOut?.nodes.map(({ name }) => name)).toEqual([
    ...['security', 'network', 'host'].map((path) => `vmess without ${path}`),
    ...['security', 'network', 'host'].map((path) => `vless without ${path}`),
  ]);
});

test('a theme has a number, a customer and nodes of its own', () => {
  const themes = themesOf(1);
  for (const key of ['number', 'name'] as const) {
    expect(new Set(themes.map((theme) => theme[key])).size, key).toBe(themes.length);
  }
  const dataset = makeDataset(1, 'sub');
  for (const [table, key] of [
    ['node', 'id'],
    ['user', 'id'],
    ['user', 'passwd'],
    ['user', 'uuid'],
  ] as const) {
    const values = column(dataset, table, key);
    expect(new Set(values).size, `${table}.${key}`).toBe(values.length);
  }
  expect(themes.filter(({ nodes }) => nodes.length >= 100)).toEqual([]);
  // the seed makes one theme and some customers, and touches nothing else
  const changed = themesOf(2).filter((theme, index) => JSON.stringify(theme) !== JSON.stringify(themes[index]));
  expect(changed.map(({ name }) => name)).toEqual(['many-nodes']);
});
