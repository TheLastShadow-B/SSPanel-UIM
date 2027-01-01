/** Limits of time for programs that open many pages, and what such a program says when it is stopped. */

/** The time was over before the work was done. */
export class Late extends Error {
  constructor(limitMs: number) {
    super(`it was not done after ${limitMs / 1000} seconds`);
  }
}

/** Ends together with the work, or with "Late" when that takes too long, also when the work itself never ends. */
export async function within<Result>(limitMs: number, work: Promise<Result>): Promise<Result> {
  const { promise: over, reject } = Promise.withResolvers<never>();
  const limit = setTimeout(() => {
    reject(new Late(limitMs));
  }, limitMs);
  try {
    return await Promise.race([work, over]);
  } finally {
    clearTimeout(limit);
  }
}

interface Work {
  readonly name: string;
  readonly begin: number;
}
const underWay = new Set<Work>();
let done = 0;

/** Does the work, and keeps its name for as long as it is under way. */
export async function named<Result>(name: string, work: () => Promise<Result>): Promise<Result> {
  const entry = { name, begin: performance.now() };
  underWay.add(entry);
  try {
    return await work();
  } finally {
    underWay.delete(entry);
    done += 1;
  }
}

/**
 * Lets the program end as soon as it is told to, and say what it was at. Without this it would say nothing, and it
 * would not even end: Playwright takes the signal for itself, and the servers for the pages keep the program going.
 */
export function sayWhereWhenStopped(): void {
  process.once('SIGTERM', () => {
    const now = performance.now();
    const works = [...underWay].map(({ name, begin }) => `${name} (for ${Math.round((now - begin) / 1000)} s)`);
    console.log(`stopped; ${done} done, under way: ${works.join(', ') || 'nothing'}`);
    // as the shell writes it: 128 and the number of the signal
    process.exit(143);
  });
}
