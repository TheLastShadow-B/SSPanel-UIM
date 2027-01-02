import { expect, test } from 'vitest';
import { countAttempt, type Attempt } from './attempt.ts';

const t = 1_800_000_000;
const attempt = (at: number, reached: Attempt['reached']): Attempt => ({ round: at - (at % 60), at, reached });

test('failures in a row are counted from the first one, and a connection that works ends them', () => {
  const first = countAttempt(undefined, attempt(t, 'connection'));
  expect(first).toMatchObject({ failures: 1, since: t });
  const second = countAttempt(first, attempt(t + 5, 'name'));
  const third = countAttempt(second, attempt(t + 20, 'nothing'));
  expect(third).toMatchObject({ failures: 3, since: t, at: t + 20, reached: 'nothing' });
  const good = countAttempt(third, attempt(t + 60, 'page'));
  expect(good).toMatchObject({ failures: 0, since: t + 60 });
  expect(countAttempt(good, attempt(t + 120, 'page'))).toMatchObject({ failures: 0, since: t + 60, at: t + 120 });
});

test('a sign-in without a page is a failure', () => {
  expect(countAttempt(undefined, attempt(t, 'sign_in')).failures).toBe(1);
});

test('what was tested before a silence of three minutes is not in a row with what comes after it', () => {
  const before = countAttempt(countAttempt(undefined, attempt(t, 'nothing')), attempt(t + 5, 'nothing'));
  expect(countAttempt(before, attempt(t + 184, 'nothing'))).toMatchObject({ failures: 3, since: t });
  expect(countAttempt(before, attempt(t + 185, 'nothing'))).toMatchObject({ failures: 1, since: t + 185 });
  const good = countAttempt(undefined, attempt(t, 'page'));
  expect(countAttempt(good, attempt(t + 180, 'page'))).toMatchObject({ since: t + 180 });
});

test('when the clock was set back, what is stamped later begins anew', () => {
  const before = countAttempt(undefined, attempt(t, 'nothing'));
  expect(countAttempt(before, attempt(t - 3600, 'nothing'))).toMatchObject({ failures: 1, since: t - 3600 });
});
