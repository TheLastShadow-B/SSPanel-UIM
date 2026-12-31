import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import { v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { judgeCases, judgePasswords, type Case, type Hash, type Tried } from './judge.ts';

const hashesFile = resolve(import.meta.dirname, 'hashes.txt');

/** Signs in with every password of hashes.txt, through the route that everybody uses, in a program of its own. */
async function tryPasswords(): Promise<readonly Tried[]> {
  const program = 'apps/api/dev/try-passwords.ts';
  // the hashes are slow on purpose, and are worked off in threads
  const { code, stdout, output } = await exec(process.execPath, [program, hashesFile], {
    env: { UV_THREADPOOL_SIZE: '8' },
  });
  if (code !== 0) throw new Error(`the passwords could not be tried: ${output.slice(-2000)}`);
  const words = (value: unknown): string[] => array(value, 'results').map((one) => string(one, 'a result'));
  return array(parseJson(stdout), 'the results').map((item) => {
    const one = object(item, 'a result');
    return { right: words(one['right']), wrong: words(one['wrong']) };
  });
}

/** Runs the tests of the sign-in. Each of them is one case. */
async function runCases(): Promise<{ readonly cases: readonly Case[]; readonly output: string }> {
  const folder = mkdtempSync(join(tmpdir(), 'panel-sign-in-'));
  try {
    const file = join(folder, 'results.json');
    const places = ['apps/api/src/features/session', 'apps/api/src/passwords', 'apps/api/src/sessions'];
    const reporters = ['--reporter=default', '--reporter=json', `--outputFile.json=${file}`];
    const { output } = await exec(resolve(v2, 'node_modules/.bin/vitest'), ['run', ...reporters, ...places]);
    const results = object(parseJson(readFileSync(file, 'utf8')), 'the results');
    const cases = array(results['testResults'], 'testResults').flatMap((item): Case[] => {
      const suite = object(item, 'a test file');
      const tests = array(suite['assertionResults'], 'assertionResults').map((test) => object(test, 'a test'));
      if (tests.length === 0) {
        return [{ name: string(suite['name'], 'name'), passed: false, reason: string(suite['message'], 'message') }];
      }
      return tests.map((test) => {
        const [reason] = array(test['failureMessages'] ?? [], 'failureMessages');
        const passed = test['status'] === 'passed';
        return {
          name: string(test['fullName'], 'fullName'),
          passed,
          ...(!passed && { reason: typeof reason === 'string' ? (reason.split('\n')[0] ?? '') : 'it did not run' }),
        };
      });
    });
    return { cases, output };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const check: Check = {
  name: 'sign-in',
  goal: 'every password that PHP stored signs in and no other one does, and the sessions keep to docs/sign-in.md',
  needs: [],
  heavy: true,
  async run() {
    const [first = '', ...lines] = readFileSync(hashesFile, 'utf8').trim().split('\n');
    const hashes = lines.map((line): Hash => {
      const one = object(parseJson(line), 'a hash');
      return {
        form: string(one['form'], 'form'),
        name: string(one['name'], 'name'),
        right: array(one['right'], 'right').length,
        wrong: array(one['wrong'], 'wrong').length,
      };
    });
    const required = readFileSync(resolve(import.meta.dirname, 'cases.txt'), 'utf8')
      .trim()
      .split('\n');
    const [tried, { cases, output }] = await Promise.all([tryPasswords(), runCases()]);

    const [right, wrong] = [judgePasswords(hashes, tried, 'right'), judgePasswords(hashes, tried, 'wrong')];
    const judged = judgeCases(required, cases);
    const differences = [...right.differences, ...wrong.differences, ...judged.differences];
    // the answers are only right for the PHP that gave them
    const reference = object(parseJson(readFileSync(resolve(v2, 'tools/reference/versions.json'), 'utf8')), 'versions');
    const current = object(parseJson(first), 'the first line')['php'] === reference['php'];
    if (!current) differences.unshift('hashes.txt was written by another PHP than the reference has; make it anew');
    return {
      passed: right.passed + wrong.passed + judged.passed + (current ? 1 : 0),
      total: right.total + wrong.total + judged.total + 1,
      differences,
      note: `right passwords accepted ${right.passed} of ${right.total}, wrong ones refused ${wrong.passed} of ${wrong.total}, cases ${judged.passed} of ${judged.total}`,
      detail: output,
    };
  },
};
export default check;
