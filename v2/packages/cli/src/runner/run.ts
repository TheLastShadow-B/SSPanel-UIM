import type { Check, NotRun, Report } from './check.ts';

export type Outcome = { readonly check: Check; readonly seconds: number } & (
  | { readonly state: 'passed' | 'failed'; readonly report: Report }
  | { readonly state: 'not run'; readonly reason: string }
);

function judge(
  result: Report | NotRun,
): { state: 'passed' | 'failed'; report: Report } | { state: 'not run'; reason: string } {
  if ('notRun' in result) return { state: 'not run', reason: result.notRun };
  const { passed, total, differences } = result;
  if (total === 0 && differences.length === 0) return { state: 'not run', reason: 'it found nothing to look at' };
  return { state: passed === total && differences.length === 0 ? 'passed' : 'failed', report: result };
}

/** The checks named, and those they need, each after the ones it needs. */
export function withNeeds(all: readonly Check[], names: readonly string[]): Check[] {
  const byName = new Map(all.map((check) => [check.name, check]));
  const ordered = new Set<Check>();
  const visit = (name: string, path: readonly string[]): void => {
    if (path.includes(name)) throw new Error(`these checks need each other: ${[...path, name].join(' > ')}`);
    const check = byName.get(name);
    if (!check)
      throw new Error(`there is no check "${name}"${path.length > 0 ? `, needed by ${path.join(' > ')}` : ''}`);
    for (const need of check.needs) visit(need, [...path, name]);
    ordered.add(check);
  };
  for (const name of names) visit(name, []);
  return [...ordered];
}

const measure = async (check: Check, args: readonly string[]): Promise<Outcome> => {
  const start = performance.now();
  const seconds = (): number => (performance.now() - start) / 1000;
  try {
    const judged = judge(await check.run(args));
    return { check, seconds: seconds(), ...judged };
  } catch (error) {
    const reason = error instanceof Error ? (error.stack ?? error.message) : String(error);
    return { check, seconds: seconds(), state: 'not run', reason: `it broke: ${reason}` };
  }
};

/** How many heavy checks run at the same time. All of them together need more than the 4 GB of a run. */
const heavyAtOnce = 3;

/** Lets at most `places` pieces of work run at once; the others wait in the order in which they came. */
function limitTo(places: number): <T>(work: () => Promise<T>) => Promise<T> {
  let free = places;
  const waiting: (() => void)[] = [];
  return async (work) => {
    if (free > 0) free--;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

/** All checks together take three to six minutes. GitHub stops them after twenty, and then nothing is known. */
const lateMs = 10 * 60 * 1000;

/** Runs checks that are in order (see withNeeds). One waits for those it needs, and a heavy one for a place. */
export async function runChecks(
  ordered: readonly Check[],
  argsOf: (check: Check) => readonly string[],
  places = heavyAtOnce,
): Promise<Outcome[]> {
  const running = new Map<string, Promise<Outcome>>();
  const heavy = limitTo(places);
  const runOne = async (check: Check): Promise<Outcome> => {
    const needed = await Promise.all(check.needs.flatMap((name) => running.get(name) ?? []));
    const missing = needed.filter(({ state }) => state !== 'passed').map((outcome) => outcome.check.name);
    if (missing.length > 0) {
      return { check, seconds: 0, state: 'not run', reason: `it needs ${missing.join(', ')} to pass first` };
    }
    return check.heavy ? heavy(() => measure(check, argsOf(check))) : measure(check, argsOf(check));
  };
  const open = new Set(ordered.map(({ name }) => name));
  for (const check of startOrder(ordered)) {
    running.set(
      check.name,
      runOne(check).finally(() => open.delete(check.name)),
    );
  }
  const timer = setTimeout(() => {
    console.error(`panel: no result yet after ${lateMs / 60_000} minutes: ${[...open].join(', ')}`);
  }, lateMs);
  const outcomes = await Promise.all(running.values());
  clearTimeout(timer);
  return ordered.flatMap((check) => outcomes.filter((outcome) => outcome.check === check));
}

/** Those that others wait for come first, so that they get a place at once. The order is otherwise kept. */
function startOrder(ordered: readonly Check[]): Check[] {
  const needed = new Set(ordered.flatMap(({ needs }) => needs));
  return [...ordered.filter(({ name }) => needed.has(name)), ...ordered.filter(({ name }) => !needed.has(name))];
}
