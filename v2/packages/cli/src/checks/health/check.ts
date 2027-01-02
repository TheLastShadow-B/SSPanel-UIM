import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import { v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { judgeCases, type Case } from '../sign-in/judge.ts';
import { judgeLimits } from './judge.ts';

const places = [
  'packages/core/src/health',
  'packages/program/src/faults',
  'apps/worker/src',
  'apps/api/src/features/faults',
];

interface Ran {
  readonly cases: readonly Case[];
  /** What each test measured, if anything. */
  readonly metas: readonly unknown[];
  readonly output: string;
}

/** Runs the tests of the faults, with a real database and a stand-in for Telegram. Each of them is one case. */
async function runCases(): Promise<Ran> {
  const folder = mkdtempSync(join(tmpdir(), 'panel-health-'));
  try {
    const file = join(folder, 'results.json');
    const reporters = ['--reporter=default', '--reporter=json', `--outputFile.json=${file}`];
    const { output } = await exec(resolve(v2, 'node_modules/.bin/vitest'), ['run', ...reporters, ...places]);
    const results = object(parseJson(readFileSync(file, 'utf8')), 'the results');
    const cases: Case[] = [];
    const metas: unknown[] = [];
    for (const item of array(results['testResults'], 'testResults')) {
      const suite = object(item, 'a test file');
      const tests = array(suite['assertionResults'], 'assertionResults').map((test) => object(test, 'a test'));
      if (tests.length === 0) {
        cases.push({ name: string(suite['name'], 'name'), passed: false, reason: string(suite['message'], 'message') });
      }
      for (const test of tests) {
        const passed = test['status'] === 'passed';
        const [reason] = array(test['failureMessages'] ?? [], 'failureMessages');
        cases.push({
          name: string(test['fullName'], 'fullName'),
          passed,
          ...(!passed && { reason: typeof reason === 'string' ? (reason.split('\n')[0] ?? '') : 'it did not run' }),
        });
        metas.push(test['meta']);
      }
    }
    return { cases, metas, output };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const check: Check = {
  name: 'health',
  goal: 'a fault of a node is found, put in the right place, told once within 90 seconds, and closed when it is over',
  needs: [],
  heavy: true,
  async run() {
    const required = readFileSync(resolve(import.meta.dirname, 'cases.txt'), 'utf8')
      .trim()
      .split('\n');
    const { cases, metas, output } = await runCases();
    const judged = judgeCases(required, cases);
    const measured = judgeLimits(metas);
    return {
      passed: judged.passed + measured.passed,
      total: judged.total + measured.total,
      differences: [...measured.differences, ...judged.differences],
      counts: measured.counts,
      note: `cases ${judged.passed} of ${judged.total}`,
      detail: output,
    };
  },
};
export default check;
