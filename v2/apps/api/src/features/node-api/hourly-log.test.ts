import { describe, expect, test } from 'vitest';
import { withHour } from './hourly-log.ts';

describe('the hours of a day', () => {
  // what PHP makes of these in HourlyUsage::add() of the old panel, for hour 9 and 11 bytes
  test.each<[string, string | undefined, string]>([
    ['a new day', undefined, `[${'0,'.repeat(9)}11${',0'.repeat(14)}]`],
    ['a day with every hour', `[${'1,'.repeat(23)}1]`, `[${'1,'.repeat(9)}12${',1'.repeat(14)}]`],
    ['a day that ends just before', `[${'1,'.repeat(8)}1]`, `[${'1,'.repeat(9)}11]`],
    ['a shorter day', '[1]', '{"0":1,"9":11}'],
    ['a day with names', '{"9":5,"x":1}', '{"9":16,"x":1}'],
    ['a fraction', `[${'0,'.repeat(9)}1.5]`, `[${'0,'.repeat(9)}12.5]`],
    [
      'an hour above what a whole number holds',
      `[${'0,'.repeat(9)}9223372036854775808]`,
      `[${'0,'.repeat(9)}9.223372036854776e+18]`,
    ],
    [
      'the same in another hour',
      `[9223372036854775808,${'1,'.repeat(8)}1]`,
      `[9.223372036854776e+18,${'1,'.repeat(8)}12]`,
    ],
    ['an hour that is text', '{"9":"5"}', '{"9":16}'],
    ['nothing', 'null', '{"9":11}'],
    ['an empty day', '[]', '{"9":11}'],
    ['an empty object', '{}', '{"9":11}'],
    ['no', 'false', '{"9":11}'],
  ])('%s', (_, usage, expected) => {
    expect(withHour(usage, 9, 11n)).toBe(expected);
  });

  test.each(['0', '5', '""', '"text"', 'true', '{"9":"x"}', '{"9":[1]}', '{"9":{}}'])('fails with %s', (usage) => {
    expect(() => withHour(usage, 9, 11n)).toThrow(TypeError);
  });
});
