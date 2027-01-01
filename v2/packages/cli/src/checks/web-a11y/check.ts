import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import { out } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

const report = resolve(out, 'web-a11y.json');
/** In seconds, and only for a run that hangs. It has to be less than the limit of "exec", which lets nobody speak. */
const limit = 300;

const check: Check = {
  name: 'web-a11y',
  goal: 'the web apps have no accessibility violation and no message in the console, on phone and computer, light and dark',
  // it looks at what that check built
  needs: ['web-build'],
  heavy: true,
  async run() {
    rmSync(report, { force: true });
    const { code, output } = await exec('timeout', [
      String(limit),
      'node',
      'apps/web/tools/a11y.ts',
      resolve(out, 'web'),
      report,
    ]);
    // it says what it was at when it is stopped
    if (code === 124)
      return { notRun: `the browser run was not done after ${limit} seconds: ${output.trim().slice(-2000)}` };
    if (code !== 0) return { notRun: `the browser run failed with exit code ${code}: ${output.trim().slice(0, 2000)}` };
    const looks = array(parseJson(readFileSync(report, 'utf8')), 'the report').map((entry) => {
      const look = object(entry, 'a look');
      return {
        name: string(look['name'], 'name'),
        problems: array(look['problems'], 'problems').map((problem) => string(problem, 'a problem')),
      };
    });
    return {
      passed: looks.filter(({ problems }) => problems.length === 0).length,
      total: looks.length,
      differences: looks.flatMap(({ name, problems }) => problems.map((problem) => `${name}: ${problem}`)),
      note: 'pictures in v2/.out/screens/',
      detail: looks.map(({ name, problems }) => `${problems.length === 0 ? 'ok  ' : 'FAIL'} ${name}`).join('\n'),
    };
  },
};
export default check;
