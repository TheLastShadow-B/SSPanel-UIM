import { expect, test } from 'vitest';
import { colourNow, isFresh, lastMoment, lineState } from './line-state.ts';

test('the colours in words', () => {
  expect((['green', 'yellow', 'red', 'gray'] as const).map(lineState)).toEqual(['ok', 'slow', 'down', 'unknown']);
});

test('a round counts until three more should have come, by the time between the rounds of its own group', () => {
  expect(isFresh(1000, 1180, 60)).toBe(true);
  expect(isFresh(1000, 1181, 60)).toBe(false);
  expect(isFresh(1000, 1360, 120)).toBe(true);
  expect(isFresh(1000, 1361, 120)).toBe(false);
});

test('a round counts at once when it is stamped up to 30 seconds ahead', () => {
  expect(lastMoment(1000)).toBe(1030);
  expect(isFresh(1030, 1000, 60)).toBe(true);
});

test('as long as nothing is confirmed, what the round read itself counts', () => {
  expect(colourNow({ raw: 'red', status: 'gray' })).toBe('red');
  expect(colourNow({ raw: 'red', status: 'green' })).toBe('green');
});
