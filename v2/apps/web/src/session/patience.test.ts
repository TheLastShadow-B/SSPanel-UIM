import { describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { patiently, pause } from './patience.ts';

const refused = (code: string, retryAfter: number | null): ApiProblem =>
  new ApiProblem({ title: '', status: 429, code, errors: [], request_id: null }, retryAfter);

/** Tries whose results are given, and the waits in between. */
function tries(...results: readonly (ApiProblem | 'in')[]) {
  const left = [...results];
  const attempt = vi.fn(() => {
    const next = left.shift();
    return next === 'in' ? Promise.resolve('in') : Promise.reject(next ?? new Error('one try too many'));
  });
  const waits: number[] = [];
  const wait = (milliseconds: number): Promise<void> => {
    waits.push(milliseconds);
    return Promise.resolve();
  };
  return { attempt, waits, result: patiently(attempt, new AbortController().signal, wait) };
}

describe('waiting for a place in the line', () => {
  it('comes again when the server said, not sooner', async () => {
    const { result, waits } = tries(refused('too_many_requests', 2), refused('too_busy', 3), 'in');
    await expect(result).resolves.toBe('in');
    expect(waits.map((ms) => Math.floor(ms / 1000))).toEqual([2, 3]);
    expect(Math.min(...waits)).toBeGreaterThan(2000);
  });

  it('gives up after two more tries', async () => {
    const last = refused('too_busy', 3);
    const { result, attempt } = tries(refused('too_busy', 3), refused('too_busy', 3), last);
    await expect(result).rejects.toBe(last);
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['a limit that is reached', refused('too_many_requests', 840)],
    ['a refusal without a time', refused('too_busy', null)],
    ['a wrong password', refused('wrong_email_or_password', null)],
    ['a service that is away', refused('unavailable', 5)],
  ])('does not repeat after %s', async (_, problem) => {
    const { result, attempt } = tries(problem);
    await expect(result).rejects.toBe(problem);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('ends when somebody no longer wants it', async () => {
    const stop = new AbortController();
    const attempt = vi.fn(() => Promise.reject(refused('too_busy', 3)));
    const result = patiently(attempt, stop.signal, pause);
    setTimeout(() => {
      stop.abort();
    }, 5);
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});
