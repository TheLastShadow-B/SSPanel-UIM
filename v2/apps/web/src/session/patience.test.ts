import { describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { createPatience, pause } from './patience.ts';

const refused = (code: string, retryAfter: number | null): ApiProblem =>
  new ApiProblem({ title: '', status: 429, code, errors: [], request_id: null }, retryAfter);

/** A page that tries to sign in, with results that are given and clocks that go on only while it waits. */
function page(...results: readonly (ApiProblem | 'in')[]) {
  const left = [...results];
  let time = 1_000_000;
  /** How far the clock of the device is from that, and how long the one that only goes on stood still. */
  let [ahead, slept] = [0, 0];
  const sentAt: number[] = [];
  const attempt = vi.fn(() => {
    sentAt.push(time - 1_000_000);
    const next = left.shift();
    return next === 'in' ? Promise.resolve('in') : Promise.reject(next ?? new Error('one try too many'));
  });
  const patiently = createPatience({
    now: () => [time + ahead, time - slept],
    wait: (milliseconds, signal) => {
      signal.throwIfAborted();
      time += milliseconds;
      return Promise.resolve();
    },
  });
  return {
    attempt,
    sentAt,
    signIn: (email = 'a@example.com', stop = new AbortController().signal) => patiently(email, attempt, stop),
    pass: (milliseconds: number) => {
      time += milliseconds;
    },
    /** The clock of the device is put right, or wrong. */
    setClock: (milliseconds: number) => {
      ahead += milliseconds;
    },
    /** The device sleeps, and only its own clock knows how long. */
    sleep: (milliseconds: number) => {
      time += milliseconds;
      slept += milliseconds;
    },
  };
}

describe('waiting for a place in the line', () => {
  it('comes again when the server said, not sooner', async () => {
    const { signIn, sentAt } = page(refused('too_many_requests', 2), refused('too_busy', 3), 'in');
    await expect(signIn()).resolves.toBe('in');
    expect(sentAt.map((ms) => Math.floor(ms / 1000))).toEqual([0, 2, 5]);
    expect(sentAt[1]).toBeGreaterThan(2000);
  });

  it('gives up after two more tries', async () => {
    const last = refused('too_busy', 3);
    const { signIn, attempt } = page(refused('too_busy', 3), refused('too_busy', 3), last);
    await expect(signIn()).rejects.toBe(last);
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it('waits for the rest when somebody corrects what they typed, and when they press again after it gave up', async () => {
    const busy = refused('too_busy', 3);
    const { signIn, sentAt, pass } = page(busy, busy, busy, busy, 'in');
    const stop = new AbortController();
    stop.abort();
    await expect(signIn('a@example.com', stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    pass(1000);
    await expect(signIn('b@example.com')).rejects.toBe(busy);
    pass(500);
    await expect(signIn('b@example.com')).resolves.toBe('in');
    expect(sentAt).toEqual([0, 3100, 6200, 9300, 12400]);
  });

  it.each([
    ['a refusal without a time', refused('too_busy', null)],
    ['a wrong password', refused('wrong_email_or_password', null)],
    ['a service that is away', refused('unavailable', 5)],
  ])('does not repeat after %s, and does not hold up the next try', async (_, problem) => {
    const { signIn, attempt, sentAt } = page(problem, 'in');
    await expect(signIn()).rejects.toBe(problem);
    expect(attempt).toHaveBeenCalledTimes(1);
    await expect(signIn()).resolves.toBe('in');
    expect(sentAt).toEqual([0, 0]);
  });

  it('ends when somebody no longer wants it', async () => {
    const stop = new AbortController();
    const attempt = vi.fn(() => Promise.reject(refused('too_busy', 3)));
    const result = createPatience({ wait: pause })('a@example.com', attempt, stop.signal);
    setTimeout(() => {
      stop.abort();
    }, 5);
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});

describe('a limit that is reached', () => {
  const limit = refused('too_many_requests', 840);

  it('sends nothing for this address until it is over, and says what is left', async () => {
    const { signIn, attempt, pass } = page(limit, 'in');
    await expect(signIn()).rejects.toBe(limit);
    pass(60_000);
    for (const same of ['a@example.com', ' A@Example.com ']) {
      await expect(signIn(same)).rejects.toMatchObject({
        code: 'too_many_requests',
        status: 429,
        retryAfterSeconds: 780,
      });
    }
    expect(attempt).toHaveBeenCalledTimes(1);
    pass(780_000);
    await expect(signIn()).resolves.toBe('in');
  });

  it('waits for the last seconds of it by itself', async () => {
    const { signIn, pass, sentAt } = page(limit, 'in');
    await expect(signIn()).rejects.toBe(limit);
    pass(838_000);
    await expect(signIn()).resolves.toBe('in');
    expect(sentAt).toEqual([0, 840_100]);
  });

  it('is over when it is over, also after the clock of the device was put back, or after it slept', async () => {
    const { signIn, pass, setClock, sleep, sentAt } = page(refused('too_many_requests', 900), limit, 'in');
    await expect(signIn()).rejects.toMatchObject({ retryAfterSeconds: 900 });
    setClock(-3_600_000);
    pass(60_000);
    await expect(signIn()).rejects.toMatchObject({ retryAfterSeconds: 840 });
    pass(900_000);
    await expect(signIn()).rejects.toBe(limit);
    sleep(900_000);
    await expect(signIn()).resolves.toBe('in');
    expect(sentAt).toEqual([0, 960_000, 1_860_000]);
  });

  it('holds for that address only', async () => {
    const { signIn, attempt } = page(limit, 'in');
    await expect(signIn()).rejects.toBe(limit);
    await expect(signIn('b@example.com')).resolves.toBe('in');
    await expect(signIn()).rejects.toMatchObject({ code: 'too_many_requests' });
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
