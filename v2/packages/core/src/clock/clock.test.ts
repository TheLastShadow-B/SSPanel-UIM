import { expect, test } from 'vitest';
import { fixedClock } from './clock.ts';
import { systemClock } from './system-clock.ts';

test('a fixed clock stands still until it is moved', () => {
  const clock = fixedClock(new Date('2026-01-31T23:59:59Z'));
  expect(clock.now().toISOString()).toBe('2026-01-31T23:59:59.000Z');
  expect(clock.now().toISOString()).toBe('2026-01-31T23:59:59.000Z');
  clock.advance(1000);
  expect(clock.now().toISOString()).toBe('2026-02-01T00:00:00.000Z');
});

test('changing a date that a fixed clock gave out does not move the clock', () => {
  const clock = fixedClock(new Date('2026-01-01T00:00:00Z'));
  clock.now().setFullYear(1999);
  expect(clock.now().getUTCFullYear()).toBe(2026);
});

test('the system clock moves forward', () => {
  const first = systemClock.now().getTime();
  expect(systemClock.now().getTime()).toBeGreaterThanOrEqual(first);
});
