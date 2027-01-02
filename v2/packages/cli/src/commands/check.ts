import { availableParallelism } from 'node:os';
import { install } from '../lib/install.ts';
import { checkNames, loadCheck } from '../runner/registry.ts';
import { score, summary } from '../runner/print.ts';
import { forget, keep } from '../runner/results.ts';
import { runChecks, withNeeds } from '../runner/run.ts';

/** Halves of the whole, for two machines. Each check is in one of them by its name, so that none can be forgotten. */
const halves: Readonly<Record<string, (name: string) => boolean>> = {
  '--web': (name) => name.startsWith('web-'),
  '--no-web': (name) => !name.startsWith('web-'),
};

/**
 * `panel check [<name> [<args>] | --web | --no-web | --list]`. Returns the exit code: 0 passed, 1 did not pass, 2 could
 * not start.
 */
export async function check(args: readonly string[]): Promise<number> {
  const [name, ...rest] = args;
  const names = checkNames();
  const half = name !== undefined && Object.hasOwn(halves, name) ? halves[name] : undefined;
  if (name !== undefined && name !== '--list' && !half && !names.includes(name)) {
    console.error(`panel: there is no check "${name}"; known: ${names.join(', ')}`);
    return 2;
  }
  if (!(await install())) return 2;
  const all = await Promise.all(names.map(loadCheck));

  if (name === '--list') {
    for (const { name, goal, needs, usage } of all) {
      const extra = [needs.length > 0 ? `after: ${needs.join(', ')}` : '', usage ? `arguments: ${usage}` : ''];
      console.log([`${name.padEnd(12)} ${goal}`, ...extra.filter(Boolean)].join('  '));
    }
    return 0;
  }

  const target = all.find((candidate) => candidate.name === name);
  if (target && rest.length > 0 && target.usage === undefined) {
    console.error(`panel: the check "${target.name}" takes no arguments`);
    return 2;
  }
  let ordered;
  try {
    ordered = withNeeds(all, target ? [target.name] : names.filter(half ?? (() => true)));
  } catch (error) {
    console.error(`panel: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  forget(ordered.map((one) => one.name));
  // each check of the pages keeps four cores busy by itself, and side by side they only take time from each other
  const places = name === '--web' && availableParallelism() < 8 ? 1 : undefined;
  const outcomes = await runChecks(ordered, (one) => (one === target ? rest : []), places);
  for (const outcome of outcomes) keep(outcome, outcome.check !== target || rest.length === 0);
  for (const line of summary(outcomes)) console.log(line);

  const passed = outcomes.filter(({ state }) => state === 'passed').length;
  const good = passed === outcomes.length;
  const own = outcomes.find((outcome) => outcome.check === target);
  if (own) console.log(`RESULT ${own.check.name} pass=${own.state === 'passed'} score=${score(own)}`);
  else console.log(`RESULT check${half ? ` ${name}` : ''} pass=${good} score=${passed}/${outcomes.length}`);
  return good ? 0 : 1;
}
