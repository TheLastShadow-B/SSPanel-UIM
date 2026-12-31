import { systemClock } from '@panel/core';
import { expect, test } from 'vitest';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';

const { visitor, account } = await testPanel();
const now = (): number => systemClock.now().getTime();
const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

test('an unknown account takes as long as a wrong password', async () => {
  // the only accounts there are, at a cost at which the check is most of the time
  const damaged = await account({ pass: 'none' });
  const { email } = await account({ pass: await storedPassword('x', 10) });
  const times = new Map<string, number[]>([email, damaged.email, 'nobody'].map((name) => [name, []]));
  await visitor().signIn('warm-up@example.com');
  // in turns, so that whatever else the machine does slows all of them
  for (let round = 0; round < 9; round++) {
    for (const [name, taken] of times) {
      const typed = name === 'nobody' ? `nobody-${round}@example.com` : name;
      const start = now();
      expect((await visitor().signIn(typed, { password: 'y' })).status).toBe(401);
      taken.push(now() - start);
    }
  }
  const [known = 0, ...others] = [...times.values()].map(median);
  expect(known).toBeGreaterThan(20);
  for (const other of others) {
    // wide enough for a busy machine; without the pretended check it is a small part, and bcrypt at 12 is four times
    expect(other).toBeGreaterThan(known / 3);
    expect(other).toBeLessThan(known * 3);
  }
});
