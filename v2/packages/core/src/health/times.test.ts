import { expect, test } from 'vitest';
import { times } from './times.ts';

const { round, attempt, secondTry, thirdTry, look, wait, turn, promise } = times;

// Whoever changes one of these times sees here whether the operator is still told in time. `panel check health`
// measures the same with a worker and a database.
test('a node that dies just after a good try is told about in time, when every try takes as long as it may', () => {
  const firstFailure = round + attempt;
  const second = firstFailure + secondTry + attempt;
  const third = Math.max(firstFailure + thirdTry, second) + attempt;
  expect(third + look).toBeLessThanOrEqual(promise);
});

test('the same when it waits for something else that began to fail', () => {
  const firstFailure = round + attempt;
  expect(firstFailure + wait + look).toBeLessThanOrEqual(promise);
});

test('a message waits long enough for every watcher to have come round', () => {
  expect(wait).toBeGreaterThan(round);
  expect(turn).toBe(round + attempt);
});
