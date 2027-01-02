import { expect, test } from 'vitest';
import { judgeLimits, type Limit } from './judge.ts';

const limits: readonly Limit[] = [{ name: 'seconds', what: 'the way', unit: 's', most: 90 }];

test('the longest of what was measured counts, and the limit itself is allowed', () => {
  expect(judgeLimits([{}, { seconds: 20 }, { seconds: 90 }], limits)).toEqual({
    passed: 1,
    total: 1,
    counts: ['the way: 90 s, at most 90 are allowed'],
    differences: [],
  });
  expect(judgeLimits([{ seconds: 20 }, { seconds: 91 }], limits)).toMatchObject({
    passed: 0,
    differences: ['the way took 91 s, and not 90'],
  });
});

test('what was not measured is no pass', () => {
  for (const metas of [[], [{}], [undefined], [{ seconds: '20' }], [{ seconds: Infinity }]]) {
    expect(judgeLimits(metas, limits)).toMatchObject({
      passed: 0,
      total: 1,
      differences: ['the way was not measured'],
    });
  }
});
