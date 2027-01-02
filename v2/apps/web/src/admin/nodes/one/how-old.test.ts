import { describe, expect, it } from 'vitest';
import { oldestOf } from './how-old.ts';

const minute = 60_000;
const now = Date.parse('2026-03-01T09:30:00+08:00');
const asked = (ago: number, error: unknown = null, every = minute) => ({
  at: now - ago,
  isAsking: false,
  error,
  every,
});

describe('what the sentence about old values is about', () => {
  it('says nothing while every answer comes', () => {
    expect(oldestOf([asked(20_000), asked(minute)], now)).toBeUndefined();
  });

  it('is the oldest of those that failed', () => {
    const [list, node] = [asked(30_000, 'away'), asked(70_000, 'away')];
    expect(oldestOf([list, node], now)).toBe(node);
    // an older one that is as it should be has no part in it
    expect(oldestOf([list, asked(70_000)], now)).toBe(list);
  });

  it('is one without an error too, when its next answer is missed for a minute', () => {
    const late = asked(2 * minute + 1);
    expect(oldestOf([asked(10_000), late], now)).toBe(late);
    expect(oldestOf([asked(2 * minute)], now)).toBeUndefined();
  });
});
