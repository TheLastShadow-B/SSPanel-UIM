import { describe, expect, test } from 'vitest';
import { hurry, nextOf, waitOfMessage, type Waiting } from './line.ts';

const now = 1_800_000_000;
const waiting = (id: number, more: Partial<Waiting> = {}): Waiting => ({
  ...{ id: String(id), kind: 'begin', reply_to: null, created_at: now - 1000 + id },
  ...{ failures: 0, tried_at: null, wait_s: 0, doubt_since: null, hurried_at: [] },
  ...more,
});
/** One that failed so often, for the last time so long ago. */
const failed = (times: number, ago: number): Partial<Waiting> => ({
  ...{ failures: times, tried_at: now - ago, wait_s: waitOfMessage(times) },
});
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

describe('a message that failed waits', () => {
  const waits = (inDoubtFor?: number): number[] =>
    [1, 2, 3, 4, 5, 6, 7, 20].map((failures) => waitOfMessage(failures, inDoubtFor) / 60);

  test('longer and longer, up to an hour, when it was refused', () => {
    expect(waits()).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
  });

  test('ten minutes at most when it is in doubt, and an hour when it has been so for an hour', () => {
    expect(waits(0)).toEqual([1, 2, 4, 8, 10, 10, 10, 10]);
    expect(waits(3599)).toEqual([1, 2, 4, 8, 10, 10, 10, 10]);
    expect(waits(3600)).toEqual([60, 60, 60, 60, 60, 60, 60, 60]);
  });
});

describe('a message in doubt, when Telegram answers again', () => {
  /** When it is due then, in seconds from now. Undefined: it goes on waiting. */
  const due = (ago: number, wait: number, hurried: readonly number[] = []): number | undefined => {
    const message = waiting(1, { failures: 5, tried_at: now - ago, wait_s: wait, doubt_since: now - 900 });
    const sooner = hurry({ ...message, hurried_at: hurried.map((before) => now - before) }, now);
    return sooner && sooner.wait_s - ago;
  };

  test('is due at once when it was tried two minutes ago, and otherwise when that is so', () => {
    expect(due(120, 600)).toBe(0);
    expect(due(300, 600)).toBe(-180);
    expect(due(15, 600)).toBe(105);
    expect(hurry(waiting(1, failed(5, 15)), now)).toEqual({ wait_s: 120, hurried_at: [now + 105] });
  });

  test('goes on waiting when it is due by then all the same', () => {
    expect(due(15, 60)).toBeUndefined();
    expect(due(15, 120)).toBeUndefined();
    expect(due(700, 600)).toBeUndefined();
    expect(hurry(waiting(1), now)).toBeUndefined();
  });

  test('hurries three times within an hour, and not once more', () => {
    expect(due(300, 600, [3000, 1000])).toBe(-180);
    expect(due(300, 600, [3599, 3000, 1000])).toBeUndefined();
    expect(due(300, 600, [3600, 3000, 1000])).toBe(-180);
    // by the time at which it will be due, and not by that of the answer
    expect(due(15, 600, [3495, 3000, 1000])).toBe(105);
    expect(due(15, 600, [3494, 3000, 1000])).toBeUndefined();
    // those ahead are from before the clock was set back
    expect(due(300, 600, [-9000, -9100, -9200])).toBe(-180);
  });
});
