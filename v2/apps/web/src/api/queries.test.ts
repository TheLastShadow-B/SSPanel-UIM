import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiProblem } from './problem.ts';
import { createQueries } from './queries.ts';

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
  [403, null, [0]],
])('after %i with Retry-After %s a page asks at the seconds %j, never sooner than it was told', async (...given) => {
  const [status, retryAfter, times] = given;
  expect(await askedAt(status, retryAfter)).toEqual(times);
});
