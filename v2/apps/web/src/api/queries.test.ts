import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiProblem } from './problem.ts';
import { createQueries, waitFor } from './queries.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Loads something that is refused once, and says after how many seconds it was asked for. */
async function askedAt(status: number, retryAfter: number | null): Promise<number[]> {
  const begun = Date.now();
  const times: number[] = [];
  const body = { title: '', status, code: `http_${status}`, errors: [], request_id: null };
  const loading = createQueries().query({
    queryKey: ['x'],
    queryFn: () => {
      times.push((Date.now() - begun) / 1000);
      return times.length === 1 ? Promise.reject(new ApiProblem(body, retryAfter)) : Promise.resolve('x');
    },
  });
  loading.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(120_000);
  return times;
}

it.each([
  [429, 7, [0, 7]],
  [429, 60, [0]],
  [503, null, [0, 1]],
  [503, 0, [0, 5]],
  [503, 30, [0, 30]],
  [503, 86_400, [0]],
  [403, null, [0]],
])('after %i with Retry-After %s a page asks at the seconds %j', async (...given) => {
  const [status, retryAfter, times] = given;
  expect(await askedAt(status, retryAfter)).toEqual(times);
});

it.each([
  [0, 5000],
  [5, 5000],
  [20, 20_000],
  [60, 60_000],
  [86_400, 60_000],
  [null, null],
])('takes Retry-After %s as %s ms', (retryAfter, milliseconds) => {
  const body = { title: '', status: 503, code: 'unavailable', errors: [], request_id: null };
  expect(waitFor(new ApiProblem(body, retryAfter))).toBe(milliseconds);
});
