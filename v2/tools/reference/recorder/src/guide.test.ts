import { readFileSync } from 'node:fs';
import { makeDataset } from '@panel/dataset';
import { expect, test } from 'vitest';
import { groups } from './groups/index.ts';
import { plannedOf } from './record.ts';

test('every recording that the guide names is there', () => {
  const guide = readFileSync(new URL('../../../../docs/recordings.md', import.meta.url), 'utf8');
  const named = [...guide.matchAll(/`((mod_mu-\w+|sub-\w+)\/[\w-]+\/[\w-]+)`/g)].map(([, name = '', group = '']) => ({
    name,
    group,
  }));
  const there = new Set(
    groups
      .filter(({ name }) => named.some(({ group }) => group === name))
      .flatMap((group) => {
        const dataset = makeDataset(1, group.size);
        return group.files.flatMap((file) => plannedOf(file, dataset).map(({ name }) => `${group.name}/${name}`));
      }),
  );
  expect(named.length).toBeGreaterThan(20);
  expect(named.filter(({ name }) => !there.has(name))).toEqual([]);
});
