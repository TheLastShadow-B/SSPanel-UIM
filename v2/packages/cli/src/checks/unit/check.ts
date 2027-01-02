import { readFileSync, rmSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { tool } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import { out, root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

const results = resolve(out, 'unit.json');
/**
 * Not run here. It measures by the clock of the machine how long a round takes, so on a busy machine it failed here
 * although nothing was wrong with the code. The check `health` runs it, and fails when it is missing there.
 */
const elsewhere = 'apps/worker/src/health/load.test.ts';

const check: Check = {
  name: 'unit',
  goal: 'every unit test passes, and none is skipped',
  needs: [],
  heavy: true,
  async run() {
    rmSync(results, { force: true });
    const { code, output } = await tool('vitest', [
      'run',
      `--exclude=${elsewhere}`,
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${results}`,
    ]);
    let text: string;
    try {
      text = readFileSync(results, 'utf8');
    } catch {
      return { notRun: `vitest wrote no results, exit code ${code}: ${output.slice(-2000)}` };
    }
    let passed = 0;
    let total = 0;
    const differences: string[] = [];
    for (const item of array(object(parseJson(text), 'the results')['testResults'], 'testResults')) {
      const suite = object(item, 'a test file');
      const file = relative(root, string(suite['name'], 'name'));
      const tests = array(suite['assertionResults'], 'assertionResults').map((test) => object(test, 'a test'));
      if (tests.length === 0) {
        // the file did not load, so its tests are unknown
        total++;
        differences.push(`${file} has no result: ${string(suite['message'], 'message')}`);
      }
      for (const test of tests) {
        total++;
        const status = string(test['status'], 'status');
        if (status === 'passed') {
          passed++;
          continue;
        }
        const reasons = array(test['failureMessages'] ?? [], 'failureMessages');
        const reason = typeof reasons[0] === 'string' ? `: ${reasons[0].split('\n')[0] ?? ''}` : '';
        differences.push(`${file} "${string(test['fullName'], 'fullName')}" ${status}${reason}`);
      }
    }
    if (code !== 0 && differences.length === 0) differences.push(`vitest failed with exit code ${code}`);
    return { passed, total, differences, detail: output };
  },
};
export default check;
