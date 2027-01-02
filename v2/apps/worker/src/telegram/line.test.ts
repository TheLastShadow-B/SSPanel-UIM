import { describe, expect, test } from 'vitest';
import { nextOf, type Waiting } from './line.ts';

const now = 1_800_000_000;
const waiting = (id: number, more: Partial<Waiting> = {}): Waiting => ({
  ...{ id: String(id), kind: 'begin', reply_to: null, created_at: now - 1000 + id },
  ...{ failures: 0, tried_at: null, in_doubt: false },
  ...more,
});
/** One that failed so often, for the last time so long ago. */
const failed = (times: number, ago: number): Partial<Waiting> => ({ failures: times, tried_at: now - ago });
const next = (messages: readonly Waiting[], open: readonly string[] = [], tried: readonly string[] = []) =>
  nextOf(messages, { stillOpen: new Set(open), tried: new Set(tried), now })?.id;

describe('the message to send next', () => {
  test('is the oldest, and one that failed waits for longer and longer and lets the others pass', () => {
    expect(next([])).toBeUndefined();
    expect(next([waiting(1), waiting(2)])).toBe('1');
    expect(next([waiting(1, failed(1, 59)), waiting(2)])).toBe('2');
    expect(next([waiting(1, failed(1, 60)), waiting(2)])).toBe('1');
    expect(next([waiting(1, failed(3, 239))])).toBeUndefined();
    expect(next([waiting(1, failed(3, 240))])).toBe('1');
    expect(next([waiting(1, failed(20, 3600))])).toBe('1');
    // the clock was set back since
    expect(next([waiting(1, failed(20, -60))])).toBe('1');
  });

  test('is none that was tried just now', () => {
    expect(next([waiting(1), waiting(2)], [], ['1'])).toBe('2');
  });

  const end = (id: number, of: number, more: Partial<Waiting> = {}) =>
    waiting(id, { kind: 'end', reply_to: String(of), ...more });
  const reminder = (id: number, of: number, more: Partial<Waiting> = {}) =>
    waiting(id, { kind: 'reminder', reply_to: String(of), ...more });

  test('is the end only, when everything is over that failed to be told', () => {
    expect(next([waiting(1, failed(1, 900)), end(2, 1)])).toBe('2');
    expect(next([reminder(2, 1, failed(1, 900)), end(3, 1)])).toBe('3');
    // one that was never tried goes out first, as it was stored
    expect(next([waiting(1), end(2, 1)])).toBe('1');
  });

  test('is the message before the end, while something of it is still broken', () => {
    expect(next([waiting(1, failed(1, 900)), end(2, 1)], ['1'])).toBe('1');
    // it waits for it, and another fault does not
    expect(next([waiting(1, failed(4, 10)), end(2, 1)], ['1'])).toBeUndefined();
    expect(next([waiting(1, failed(4, 10)), end(2, 1), waiting(3)], ['1'])).toBe('3');
  });

  test('is one that something newer waits for, once', () => {
    const newer = end(2, 1, { created_at: now - 20 });
    expect(next([waiting(1, failed(6, 21)), newer], ['1'])).toBe('1');
    expect(next([waiting(1, failed(7, 19)), newer], ['1'])).toBeUndefined();
  });

  test('is never an end before an older one about the same', () => {
    expect(next([end(2, 1, failed(1, 900)), end(3, 1)], ['1'])).toBe('2');
    expect(next([end(2, 1, failed(5, 10)), end(3, 1)], [])).toBeUndefined();
  });

  test('is not held up by what another fault answers', () => {
    // the second one explains the first one, and is a fault of its own
    expect(next([waiting(1, failed(4, 10)), waiting(2, { reply_to: '1' })], ['1', '2'])).toBe('2');
  });
});
