import { isObject } from '../../lib/json.ts';

/** Something that a test measured and handed on with its result. */
export interface Limit {
  /** What the test calls it in its `meta`. */
  readonly name: string;
  readonly what: string;
  readonly unit: string;
  readonly most: number;
}

export const limits: readonly Limit[] = [
  {
    name: 'secondsFromDeath',
    what: 'from the death of a node, just after a good try, to the message',
    unit: 's by the clock of the panel',
    most: 90,
  },
  {
    name: 'secondsToMessage',
    what: 'from the first failed result to the message',
    unit: 's by the clock of the panel',
    most: 90,
  },
  { name: 'millisecondsOfRound', what: 'a round with 500 nodes and 4 watchers', unit: 'ms', most: 999 },
];

export interface Measured {
  readonly passed: number;
  readonly total: number;
  /** What came out, for the eye. */
  readonly counts: readonly string[];
  readonly differences: readonly string[];
}

/** Compares what the tests measured with the limits. What nobody measured has failed. `metas`: one for each test. */
export function judgeLimits(metas: readonly unknown[], most: readonly Limit[] = limits): Measured {
  const counts: string[] = [];
  const differences: string[] = [];
  for (const limit of most) {
    const values = metas.flatMap((meta) => {
      const value = isObject(meta) ? meta[limit.name] : undefined;
      return typeof value === 'number' && Number.isFinite(value) ? [value] : [];
    });
    const worst = values.length > 0 ? Math.max(...values) : undefined;
    counts.push(`${limit.what}: ${worst ?? 'not measured'} ${limit.unit}, at most ${limit.most} are allowed`);
    if (worst === undefined) differences.push(`${limit.what} was not measured`);
    else if (worst > limit.most) differences.push(`${limit.what} took ${worst} ${limit.unit}, and not ${limit.most}`);
  }
  return { passed: most.length - differences.length, total: most.length, counts, differences };
}
