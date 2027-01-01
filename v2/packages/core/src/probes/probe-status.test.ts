import { describe, expect, test } from 'vitest';
import { median, readingOf, settle, type ProbeColour, type ProbeResult, type ProbeState } from './probe-status.ts';

/** A target of one carrier: a number for each attempt that worked, and null for one that did not. */
const target = (carrier: string, ...latencies: readonly (number | null)[]): ProbeResult => ({
  carrier,
  samples: latencies.map((latencyMs) =>
    latencyMs === null ? { latencyMs, error: 'timeout' } : { latencyMs, error: null },
  ),
});

test('the median is the middle of the sorted values, or the middle between two', () => {
  expect(median([])).toBeUndefined();
  expect(median([10])).toBe(10);
  expect(median([10, 9, 100])).toBe(10);
  expect(median([4, 1, 2, 3])).toBe(2.5);
  expect(median([1.005, 1.005])).toBe(1.01);
});

describe('what one round says', () => {
  test.each<[string, readonly ProbeResult[], ProbeColour]>([
    ['no target', [target('unicom', 1)], 'gray'],
    ['all worked', [target('telecom', 250, 250)], 'green'],
    ['one failed', [target('telecom', 1, null)], 'yellow'],
    ['one target is slow', [target('telecom', 1, 1, 1), target('telecom', 250.01)], 'yellow'],
    ['one attempt is slow, but not the median', [target('telecom', 1, 1, 2000)], 'green'],
    ['none worked', [target('telecom', null), target('telecom', null)], 'red'],
  ])('%s', (_, results, raw) => {
    expect(readingOf(results, 'telecom', 250).raw).toBe(raw);
  });

  test('counts the attempts and targets of its own carrier', () => {
    const results = [target('telecom', 10, null, 30), target('mobile', 1000), target('telecom', 21)];
    expect(readingOf(results, 'telecom', 250)).toEqual({
      raw: 'yellow',
      success: 3,
      attempts: 4,
      latencyMs: 21,
      targets: 2,
    });
  });
});

test('people see red after three rounds in a row and another colour after two', () => {
  const seen: string[] = [];
  let state: ProbeState | undefined;
  for (const raw of ['green', 'green', 'red', 'red', 'red', 'red', 'yellow', 'green', 'green', 'gray'] as const) {
    state = settle(raw, state);
    seen.push(`${state.raw} ${state.streak} ${state.status}`);
  }
  expect(seen).toEqual([
    'green 1 gray',
    'green 2 green',
    'red 1 green',
    'red 2 green',
    'red 3 red',
    'red 3 red',
    'yellow 1 red',
    'green 1 red',
    'green 2 green',
    'gray 1 gray',
  ]);
});

test('a first round without a measurement is the first of its kind', () => {
  expect(settle('gray', undefined)).toEqual({ raw: 'gray', status: 'gray', streak: 1 });
});
