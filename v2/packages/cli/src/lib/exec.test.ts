import { expect, test } from 'vitest';
import { exec } from './exec.ts';

test('a program that hangs is stopped with what it has started, and its last words are kept', async () => {
  // the sleep is a program of its own and keeps the output open
  const hanging = exec('sh', ['-c', 'echo "pid $$"; sleep 60; echo never'], { limitMs: 500 });
  const start = performance.now();
  const error: unknown = await hanging.catch((reason: unknown) => reason);
  expect(performance.now() - start).toBeLessThan(5000);
  const message = error instanceof Error ? error.message : '';
  expect(message).toMatch(/^sh was not done after 0\.5 s and was stopped; it had said: pid \d+\n$/);
  const group = -Number(/pid (\d+)/.exec(message)?.[1]);
  // nothing of the group is left
  await expect.poll(() => isThere(group)).toBe(false);
});

test('a program that ends in time is left alone', async () => {
  expect(await exec('sh', ['-c', 'echo out; echo err >&2; exit 3'], { limitMs: 20_000 })).toMatchObject({
    code: 3,
    stdout: 'out\n',
  });
});

function isThere(group: number): boolean {
  try {
    process.kill(group, 0);
    return true;
  } catch {
    return false;
  }
}
