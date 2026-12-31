import { expect, test } from 'vitest';
import { judgeCases, judgePasswords } from './judge.ts';

test('a password counts only when it got the answer that PHP gives', () => {
  const hashes = [{ form: 'bcrypt', name: 'empty', right: 2, wrong: 2 }];
  const tried = [{ right: ['right', 'wrong'], wrong: ['wrong'] }];
  expect(judgePasswords(hashes, tried, 'right')).toEqual({
    passed: 1,
    total: 2,
    differences: ['bcrypt, password "empty": the right password 2 is wrong'],
  });
  expect(judgePasswords(hashes, tried, 'wrong').differences).toEqual([
    'bcrypt, password "empty": the wrong password 2 is not tried',
  ]);
  expect(judgePasswords(hashes, [], 'right').passed).toBe(0);
});

test('a case that is missing counts like one that failed', () => {
  const ran = [
    { name: 'one', passed: true },
    { name: 'two', passed: false, reason: 'expected 1' },
    { name: 'new', passed: true },
  ];
  expect(judgeCases(['one', 'two', 'three'], ran)).toEqual({
    passed: 2,
    total: 4,
    differences: ['case "two": expected 1', 'case "three" did not run'],
  });
});
