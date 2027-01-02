import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { repeat } from './repeat.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Work that takes so long, and how often it was begun and how many were going on at the same time at most. */
function work(ms: number) {
  const seen = { begun: 0, going: 0, most: 0 };
  return {
    seen,
    do: async () => {
      seen.begun++;
      seen.going++;
      seen.most = Math.max(seen.most, seen.going);
      await new Promise((resolve) => setTimeout(resolve, ms));
      seen.going--;
    },
  };
}

test('it begins at once, and then every 15 seconds', async () => {
  const quick = work(100);
  const repeated = repeat(quick.do, 15_000);
  expect(quick.seen.begun).toBe(1);
  await vi.advanceTimersByTimeAsync(14_999);
  expect(quick.seen.begun).toBe(1);
  await vi.advanceTimersByTimeAsync(45_001);
  expect(quick.seen.begun).toBe(5);
  await vi.advanceTimersByTimeAsync(100);
  await repeated.stop();
});

test('one that takes longer is followed by the next, and never overlaps it', async () => {
  const slow = work(40_000);
  const repeated = repeat(slow.do, 15_000);
  await vi.advanceTimersByTimeAsync(39_999);
  expect(slow.seen.begun).toBe(1);
  await vi.advanceTimersByTimeAsync(40_002);
  expect(slow.seen).toMatchObject({ begun: 3, most: 1 });
  const stopped = repeated.stop();
  await vi.advanceTimersByTimeAsync(40_000);
  await stopped;
});

test('it can be asked for at once, and while it is going on it is done once more', async () => {
  const quick = work(100);
  const repeated = repeat(quick.do, 15_000);
  for (let times = 0; times < 5; times++) repeated.now();
  await vi.advanceTimersByTimeAsync(300);
  expect(quick.seen).toMatchObject({ begun: 2, most: 1 });
  await repeated.stop();
});

test('stopping waits for the one that is going on, and there is none after it', async () => {
  const slow = work(1000);
  const repeated = repeat(slow.do, 15_000);
  repeated.now();
  let isStopped = false;
  const stopped = repeated.stop().then(() => (isStopped = true));
  await vi.advanceTimersByTimeAsync(999);
  expect(isStopped).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await stopped;
  repeated.now();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(slow.seen.begun).toBe(1);
});
