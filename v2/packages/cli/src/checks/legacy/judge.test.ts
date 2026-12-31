import { expect, test } from 'vitest';
import { judge } from './judge.ts';
import { readCases } from './read.ts';

const versions = '{"php":"8.4.29"}';
const read = (question: object, output: string | null): ReturnType<typeof readCases> =>
  readCases(`${versions}\n${JSON.stringify({ rule: 'a slash is escaped', question, output })}\n`);
const slash = { function: 'json', value: 'a/b' };

test('the same output is no difference', () => {
  expect(judge(read(slash, String.raw`"a\/b"`).cases)).toEqual([]);
});

test('another output, and a refusal on one side only, are named with their rule', () => {
  expect(judge(read(slash, '"a/b"').cases)[0]).toContain('a slash is escaped');
  expect(judge(read(slash, null).cases)[0]).toContain('PHP gives refused');
});

test('a case that cannot be read stops the check', () => {
  expect(() => read({ function: 'xml', value: null }, '')).toThrow();
  expect(() => read({ function: 'json', value: 7 }, '7')).toThrow();
});
