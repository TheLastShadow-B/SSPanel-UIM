import { expect, test } from 'vitest';
import { clockIn } from './zone.ts';

test('the clocks of a zone with half hours, before and after they are changed', () => {
  const { text, hour } = clockIn('America/St_Johns');
  const change = Date.UTC(2026, 2, 8, 5, 30) / 1000;
  expect([text(change - 1), hour(change - 1)]).toEqual(['2026-03-08T01:59:59-03:30', 1]);
  expect([text(change), hour(change)]).toEqual(['2026-03-08T03:00:00-02:30', 3]);
});

test('midnight is hour 0 of the day that begins', () => {
  const { text, hour } = clockIn('Asia/Shanghai');
  const midnight = Date.UTC(2026, 1, 28, 16) / 1000;
  expect([text(midnight), hour(midnight)]).toEqual(['2026-03-01T00:00:00+08:00', 0]);
  expect(clockIn('UTC').text(0)).toBe('1970-01-01T00:00:00+00:00');
});
