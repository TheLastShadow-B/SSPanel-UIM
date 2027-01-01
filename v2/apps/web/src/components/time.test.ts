import { describe, expect, it } from 'vitest';
import { fullTime, momentIn, offsetOf } from './time.ts';

describe('a time of the API', () => {
  it('stays in the zone of the panel, whatever zone the browser is in', () => {
    expect(fullTime('2026-03-01T00:29:40+08:00')).toBe('2026-03-01 00:29:40');
    expect(fullTime('2026-02-28T12:59:59.250-09:30')).toBe('2026-02-28 12:59:59');
  });

  it('says how far that zone is from UTC', () => {
    expect(offsetOf('2026-03-01T00:29:40+08:00')).toBe(480);
    expect(offsetOf('2026-03-01T00:29:40-09:30')).toBe(-570);
    expect(offsetOf('2026-03-01T00:29:40Z')).toBe(0);
    expect(offsetOf('yesterday')).toBeNull();
  });
});

it('writes a moment of the browser in the zone of the panel', () => {
  const moment = Date.UTC(2026, 1, 28, 17, 30, 5);
  expect(momentIn(moment, 480)).toBe('2026-03-01 01:30:05');
  expect(momentIn(moment, -570)).toBe('2026-02-28 08:00:05');
});
