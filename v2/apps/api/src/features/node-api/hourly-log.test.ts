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

  // what PHP makes of these there, for the hour that is named and 11 bytes
  test.each<[string, string, number, string]>([
    ['a space before the day', ' [1,2,3]', 1, '[1,13,3]'],
    ['a space behind it', '[1,2,3] ', 1, '[1,13,3]'],
    ['spaces between the hours', '[1 , 2 ,3]', 1, '[1,13,3]'],
    ['a space before the first hour', '[ 1,2,3]', 1, '[1,13,3]'],
    ['a space behind the first hour', '[1 ,2,3]', 1, '[1,13,3]'],
    ['a space behind the last hour but one', '[1,2 ,3]', 0, '[12,2,3]'],
    ['spaces all over', '[ 1, 2, 3 ]\n', 1, '[1,13,3]'],
    ['an hour below zero', '[-5,7]', 1, '[-5,18]'],
    ['a fraction in another hour', '[1.5,7]', 1, '[1.5,18]'],
    ['an hour of 18 digits', '[999999999999999999,1]', 0, '[1000000000000000010,1]'],
    ['an hour of 19 digits', '[1000000000000000000,1]', 0, '[1000000000000000011,1]'],
    ['the largest whole number', '[9223372036854775807,1]', 0, '[9.223372036854776e+18,1]'],
    ['the last hour that is there', '[7,8,9]', 2, '[7,8,20]'],
    ['the first hour that is not', '[1,2,3]', 3, '[1,2,3,11]'],
    ['the hour 0 of a day with names', '{"x":1}', 0, '{"x":1,"0":11}'],
    ['the hour 0 of nothing', 'null', 0, '[11]'],
  ])('%s', (_, usage, hour, expected) => {
    expect(withHour(usage, hour, 11n)).toBe(expected);
  });

  test.each(['0', '5', '""', '"text"', 'true', '{"9":"x"}', '{"9":[1]}', '{"9":{}}'])('fails with %s', (usage) => {
    expect(() => withHour(usage, 9, 11n)).toThrow(TypeError);
  });
});
