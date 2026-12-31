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

/** Runs checks that are in order (see withNeeds). One waits only for those it needs. */
export async function runChecks(
  ordered: readonly Check[],
  argsOf: (check: Check) => readonly string[],
): Promise<Outcome[]> {
  const running = new Map<string, Promise<Outcome>>();
  const runOne = async (check: Check): Promise<Outcome> => {
    const needed = await Promise.all(check.needs.flatMap((name) => running.get(name) ?? []));
    const missing = needed.filter(({ state }) => state !== 'passed').map((outcome) => outcome.check.name);
    if (missing.length > 0) {
      return { check, seconds: 0, state: 'not run', reason: `it needs ${missing.join(', ')} to pass first` };
    }
    const start = performance.now();
    const seconds = (): number => (performance.now() - start) / 1000;
    try {
      const judged = judge(await check.run(argsOf(check)));
      return { check, seconds: seconds(), ...judged };
    } catch (error) {
      const reason = error instanceof Error ? (error.stack ?? error.message) : String(error);
      return { check, seconds: seconds(), state: 'not run', reason: `it broke: ${reason}` };
    }
  };
  for (const check of ordered) running.set(check.name, runOne(check));
  return Promise.all(running.values());
}
