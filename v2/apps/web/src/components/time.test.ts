import { expect, it } from 'vitest';
import { fullTime } from './time.ts';

it('writes a time of the API in the zone of the panel, whatever zone the browser is in', () => {
  expect(fullTime('2026-03-01T00:29:40+08:00')).toBe('2026-03-01 00:29:40');
  expect(fullTime('2026-02-28T12:59:59.250-09:30')).toBe('2026-02-28 12:59:59');
  expect(fullTime('2026-02-28T12:59:59Z')).toBe('2026-02-28 12:59:59');
});
