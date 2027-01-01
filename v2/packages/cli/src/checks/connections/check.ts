import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { tool } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import type { Check } from '../../runner/check.ts';
import { judgeCases, type Case } from '../sign-in/judge.ts';

const config = 'apps/api/src/config/connections/vitest.config.ts';

/** One file of cases, by the name of the part of the configuration that it is about. */
interface Part {
  readonly name: string;
  readonly cases: readonly Case[];
}

/** Runs the cases, or those whose name has the given text in it. */
async function runCases(text: string): Promise<{ readonly parts: readonly Part[]; readonly output: string }> {
  const folder = mkdtempSync(join(tmpdir(), 'panel-connections-'));
  try {
    const file = join(folder, 'results.json');
    const only = text === '' ? [] : ['--testNamePattern', text.replaceAll(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`)];
    const reporters = ['--reporter=default', '--reporter=json', `--outputFile.json=${file}`];
    const { output } = await tool('vitest', ['run', '--config', config, ...reporters, ...only]);
    const results = object(parseJson(readFileSync(file, 'utf8')), 'the results');
    const parts = array(results['testResults'], 'testResults').map((item): Part => {
      const suite = object(item, 'a file of cases');
      const name = parse(string(suite['name'], 'name')).base.replace('.case.ts', '');
      const tests = array(suite['assertionResults'], 'assertionResults')
        .map((test) => object(test, 'a case'))
        .filter((test) => text === '' || string(test['fullName'], 'fullName').includes(text));
      const cases = tests.map((test): Case => {
        const [reason] = array(test['failureMessages'] ?? [], 'failureMessages');
        const passed = test['status'] === 'passed';
        return {
          name: `${name}: ${string(test['fullName'], 'fullName')}`,
          passed,
          ...(!passed && { reason: typeof reason === 'string' ? (reason.split('\n')[0] ?? '') : 'it did not run' }),
        };
      });
      // the file did not load, or its servers did not start
      const message = typeof suite['message'] === 'string' ? suite['message'] : '';
      if (message !== '') cases.unshift({ name, passed: false, reason: message.split('\n')[0] ?? '' });
      return { name, cases };
    });
    return { parts, output };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const check: Check = {
  name: 'connections',
  goal: 'every setting for the database and Redis, and the time zone, has its effect on real servers',
  needs: [],
  heavy: true,
  usage: 'a part of the name of a case',
  async run(args) {
    if (!process.env['PANEL_CONNECTIONS']) {
      return { notRun: 'its servers are not there: v2/tools/server/connections.sh starts them for `panel check`' };
    }
    const text = args.join(' ');
    const required = readFileSync(resolve(import.meta.dirname, 'cases.txt'), 'utf8')
      .trim()
      .split('\n')
      .filter((name) => name.slice(name.indexOf(': ') + 2).includes(text));
    const { parts, output } = await runCases(text);
    const cases = parts.flatMap((part) => part.cases);
    return {
      ...judgeCases(required, cases),
      note: parts
        .filter((part) => part.cases.length > 0)
        .map(({ name, cases: own }) => `${name} ${own.filter(({ passed }) => passed).length} of ${own.length}`)
        .join(', '),
      detail: output,
    };
  },
};
export default check;
