import { expect, test } from 'vitest';
import { roundTo } from './round.ts';

// round($value, 2) of PHP 8.4.29
test.each([
  [1.005, 1.01],
  [-1.005, -1.01],
  [1.255, 1.26],
  [2.675, 2.68],
  [0.285, 0.29],
  [5.055, 5.06],
  [1234567.895, 1234567.9],
  [0.005, 0.01],
  [9.995, 10],
  [33.333333333333336, 33.33],
  [0, 0],
  [-0, -0],
  // no digits behind the point are left
  [1e15 + 0.25, 1e15 + 0.25],
  [1e17, 1e17],
  [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
])('%d becomes %d', (value, rounded) => {
  expect(roundTo(value, 2)).toBe(rounded);
});
