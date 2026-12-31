import { expect, test } from 'vitest';
import type { Problem, Report } from './check.ts';
import { linesOf, summary } from './print.ts';
import type { Outcome } from './run.ts';

const failed = (report: Partial<Report>): Outcome => ({
  check: { name: 'one', goal: 'the goal', needs: [], run: () => Promise.reject(new Error('not used')) },
  state: 'failed',
  seconds: 1,
  report: { passed: 0, total: 9, differences: [], ...report },
});
const problem = (name: string, lines: number): Problem => ({
  lines: [name, ...Array.from({ length: lines - 1 }, (_, index) => `${name} ${index + 2}`)],
});

test('a problem of several lines is shown whole or not at all, and all of it fits into 40 lines', () => {
  const lines = summary([failed({ differences: Array.from({ length: 30 }, (_, index) => problem(`p${index}`, 7)) })]);
  expect(lines.length).toBeLessThanOrEqual(39); // and the RESULT line
  expect(lines.filter((line) => /^ {2}p\d+$/.test(line))).toHaveLength(5);
  expect(lines.filter((line) => /^ {4}p\d+ 7$/.test(line))).toHaveLength(5);
  expect(lines.at(-1)).toBe('  25 more, all of it in v2/.out/one.txt');
});

test('the first problem is shown even if it is longer than the room there is', () => {
  const lines = summary([failed({ differences: [problem('long', 60), 'short'] })]);
  expect(lines).toContain('    long 60');
  expect(lines).not.toContain('  short');
});

test('counts stand above the problems, and a heading in place of the goal', () => {
  const lines = summary([failed({ counts: ['a  1 of 2'], heading: 'where it differs', differences: ['x'] })]);
  expect(lines.slice(1)).toEqual(['  a  1 of 2', 'one: where it differs', '  x', '  all of it in v2/.out/one.txt']);
});

test('the file has the full lines of a problem, the screen the short ones', () => {
  const both: Problem = { lines: ['name', 'first'], full: ['name', 'first', 'second'] };
  expect(linesOf(both)).toEqual(['name', '  first']);
  expect(linesOf(both, true)).toEqual(['name', '  first', '  second']);
  expect(linesOf('text', true)).toEqual(['text']);
});
