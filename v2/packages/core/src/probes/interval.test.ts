import { expect, test } from 'vitest';
import { secondsBetweenRounds } from './interval.ts';

test('a round takes whole minutes, and more of them with every six addresses', () => {
  // 22 seconds for each six, and 15 besides
  expect([0, 1, 6, 12, 13, 18, 19, 30, 31, 60].map(secondsBetweenRounds)).toEqual([
    60, 60, 60, 60, 120, 120, 120, 180, 180, 240,
  ]);
});
