import { expect, test } from 'vitest';
import { Judge } from './judge.ts';

function differencesOf(expected: unknown, got: unknown): [number, number, readonly string[]] {
  const judge = new Judge();
  judge.equal(expected, got, 'it');
  return [judge.passed, judge.total, judge.differences];
}

test('what is equal in every part passes, and every part counts', () => {
  expect(differencesOf({ a: [1, 'x', null], b: {} }, { b: {}, a: [1, 'x', null] })).toEqual([5, 5, []]);
});

test('another type, a missing name and one too many are differences', () => {
  expect(differencesOf({ a: 443 }, { a: '443' })[2]).toEqual(['it.a: 443 expected, "443" answered']);
  expect(differencesOf({ a: null }, {})[2]).toEqual(['it.a: null expected, nothing answered']);
  expect(differencesOf({}, { a: null })[2]).toEqual(['it.a: nothing expected, null answered']);
  expect(differencesOf({}, { __proto__: null, constructor: 1 })[2]).toHaveLength(1);
  expect(differencesOf([1, 2], [1])[2]).toEqual(['it: 2 expected, 1 there']);
  expect(differencesOf({}, [])[2]).toEqual(['it: {} expected, [] answered']);
  expect(differencesOf([{ a: [1] }], [{ a: [2] }])[2]).toEqual(['it[0].a[0]: 1 expected, 2 answered']);
});

test('nothing is never equal to anything, not even to nothing', () => {
  expect(differencesOf(undefined, undefined)[0]).toBe(0);
});

test('a long value is cut', () => {
  expect(differencesOf('x'.repeat(500), '')[2][0]?.length).toBeLessThan(170);
});

test('a secret is not printed', () => {
  expect(differencesOf({ hidden: true }, 'canary-config-x')[2]).toEqual([
    'it: {"hidden":true} expected, a secret answered',
  ]);
});
