// Runs one check of `panel check` in the workspace that this file is in, without installing anything first.
import { loadCheck } from '../../../packages/cli/src/runner/registry.ts';
import { runChecks } from '../../../packages/cli/src/runner/run.ts';

const [name = '', ...args] = process.argv.slice(2);
const [outcome] = await runChecks([await loadCheck(name)], () => args);
if (outcome?.state !== 'passed') {
  console.log(JSON.stringify(outcome?.state === 'failed' ? outcome.report.differences.slice(0, 3) : outcome));
}
// what a broken check has left open must not keep the program alive
process.exit(outcome?.state === 'passed' ? 0 : 1);
