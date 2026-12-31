import { install } from '../lib/install.ts';
import { checkNames, loadCheck } from '../runner/registry.ts';
import { score, summary } from '../runner/print.ts';
import { forget, keep } from '../runner/results.ts';
import { runChecks, withNeeds } from '../runner/run.ts';

/** `panel check [<name> [<args>] | --list]`. Returns the exit code: 0 passed, 1 did not pass, 2 could not start. */
export async function check(args: readonly string[]): Promise<number> {
  const [name, ...rest] = args;
  const names = checkNames();
  if (name !== undefined && name !== '--list' && !names.includes(name)) {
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
    ordered = withNeeds(all, target ? [target.name] : names);
  } catch (error) {
    console.error(`panel: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  forget(ordered.map((one) => one.name));
  const outcomes = await runChecks(ordered, (one) => (one === target ? rest : []));
  for (const outcome of outcomes) keep(outcome, outcome.check !== target || rest.length === 0);
  for (const line of summary(outcomes)) console.log(line);

  const passed = outcomes.filter(({ state }) => state === 'passed').length;
  const good = passed === outcomes.length;
  const own = outcomes.find((outcome) => outcome.check === target);
  if (own) console.log(`RESULT ${own.check.name} pass=${own.state === 'passed'} score=${score(own)}`);
  else console.log(`RESULT check pass=${good} score=${passed}/${outcomes.length}`);
  return good ? 0 : 1;
}
