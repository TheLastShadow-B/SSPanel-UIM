import { expect, test } from 'vitest';
import { writeIdentical } from './recordings.ts';

const groups = new Map([
  ['read', 10],
  ['write', 5],
]);
const at = (commit: string, same: number, all: number) => ({ commit, same, all });

test('the scoreboard has a number only for what was measured at this commit', () => {
  const nothing = 'not measured, 15 recorded; run `panel check recordings all`';
  expect(writeIdentical(groups, new Map(), 'c1')).toBe(nothing);
  expect(writeIdentical(groups, new Map([['read', at('c0', 10, 10)]]), 'c1')).toBe(nothing);
  // the group has other recordings by now
  expect(writeIdentical(groups, new Map([['read', at('c1', 9, 9)]]), 'c1')).toBe(nothing);
});

test('groups that were not measured are named', () => {
  const both = new Map([
    ['read', at('c1', 3, 10)],
    ['write', at('c1', 5, 5)],
  ]);
  expect(writeIdentical(groups, both, 'c1')).toBe('8 of 15');
  both.delete('write');
  expect(writeIdentical(groups, both, 'c1')).toBe('3 of 10 in read; not measured: write');
});

test('with changes that are not committed, the number may be older than the files', () => {
  const measured = new Map([['read', at('c1-dirty', 3, 10)]]);
  expect(writeIdentical(new Map([['read', 10]]), measured, 'c1-dirty')).toBe('3 of 10, files may have changed since');
});
