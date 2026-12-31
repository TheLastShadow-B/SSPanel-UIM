import { expect, test } from 'vitest';
import { judge } from './judge.ts';
import { readCases } from './read.ts';

const cases = (output: string | null): unknown => ({
  cases: [{ rule: 'a slash is escaped', question: { function: 'json', value: 'a/b' }, output }],
});

test('the same output is no difference', () => {
  expect(judge(readCases(cases(String.raw`"a\/b"`)))).toEqual([]);
});

test('another output, and a refusal on one side only, are named with their rule', () => {
  expect(judge(readCases(cases('"a/b"')))[0]).toContain('a slash is escaped');
  expect(judge(readCases(cases(null)))[0]).toContain('PHP gives refused');
});

test('a case that cannot be read stops the check', () => {
  expect(() => readCases({ cases: [{ rule: 'x', question: { function: 'xml', value: null }, output: '' }] })).toThrow();
  expect(() => readCases({ cases: [{ rule: 'x', question: { function: 'json', value: 7 }, output: '7' }] })).toThrow();
});
