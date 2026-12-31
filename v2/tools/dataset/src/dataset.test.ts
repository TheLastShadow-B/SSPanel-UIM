import { loadDataset, parseDataset } from '@panel/db/tools';
import { testDatabase } from '@panel/db/testing';
import { describe, expect, test } from 'vitest';
import { canaries, checksum, holds, makeDataset, Random } from './index.ts';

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

describe.each([1, 2, 3, 4, 5, 6, 7, 8])('with the seed %i', (seed) => {
  const dataset = makeDataset(seed, 'small');

  test('nothing is missing', () => {
    expect(holds(dataset).filter(({ count }) => count === 0)).toEqual([]);
  });

  test('the database takes every value as it is', async () => {
    const { untouched } = await loadDataset(options, parseDataset(JSON.parse(JSON.stringify(dataset))));
    expect(untouched).toEqual([]);
  });
});

test('the large one has 10,000 customers and fits too', async () => {
  const dataset = makeDataset(1, 'large');
  expect(column(dataset, 'user', 'id')).toHaveLength(10_000);
  const { rows } = await loadDataset(options, dataset);
  expect(rows).toBeGreaterThan(20_000);
});

test('every value of a secret column is a canary', () => {
  const dataset = makeDataset(1, 'small');
  for (const { where, text } of canaries) {
    const [table = '', name = ''] = where.split('.');
    // these two hold other things as well, and the last is a file of the reference panel
    if (where === 'node.custom_config' || where === 'config.value' || table === 'config') continue;
    const others = column(dataset, table, name).filter((value) => value !== '' && value?.includes(text) !== true);
    expect(others, where).toEqual([]);
  }
});
