import { systemClock } from '@panel/core';
import { expect, test } from 'vitest';
import { storedPassword } from '../../testing/stored.ts';
import { testPanel } from './fixture.ts';

const { visitor, account } = await testPanel();
const now = (): number => systemClock.now().getTime();
const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** How long one wrong try takes. */
async function time(email: string): Promise<number> {
  const someone = visitor();
  const start = now();
  expect((await someone.signIn(email, { password: 'y' })).status).toBe(401);
  return now() - start;
}

/**
 * How many times as long `other` takes as `known`: the median over pairs. Both of a pair run right after each other,
 * so whatever else the machine does at that moment slows both, and one that is hit alone is only one pair of many.
 * Which one goes first changes every time.
 */
async function ratio(known: string, other: (pair: number) => string): Promise<number> {
  const ratios: number[] = [];
  for (let pair = 0; pair < 15; pair++) {
    const names = [known, other(pair)];
    if (pair % 2 === 1) names.reverse();
    const taken = new Map<string, number>();
    for (const name of names) taken.set(name, await time(name));
    ratios.push((taken.get(other(pair)) ?? 0) / (taken.get(known) ?? 0));
  }
  return median(ratios);
}

// three runs of two pairs of kinds take their time on a busy machine
const patience = { timeout: 120_000 };

test(
  'an unknown account, or one whose password cannot be read, takes as long as a wrong password, within a factor of 1.3',
  patience,
  async () => {
    // the only accounts there are, at a cost at which the check is nearly all of the time
    await time('warm-up@example.com');
    let run = 0;
    for (const who of ['unknown', 'damaged'] as const) {
      const seen: number[] = [];
      let isEqual = false;
      // a no is only a no when it comes three times
      while (!isEqual && seen.length < 3) {
        run++;
        // accounts of its own for each run: two runs would be more failures than one account may have
        const damaged = await account({ pass: 'none' });
        const { email } = await account({ pass: await storedPassword('x', 10) });
        const found = await ratio(email, (pair) =>
          who === 'unknown' ? `nobody-${run}-${pair}@example.com` : damaged.email,
        );
        seen.push(found);
        isEqual = found > 1 / 1.3 && found < 1.3;
      }
      expect([who, seen.map((one) => one.toFixed(2)), isEqual]).toEqual([who, seen.map((one) => one.toFixed(2)), true]);
    }
  },
);
