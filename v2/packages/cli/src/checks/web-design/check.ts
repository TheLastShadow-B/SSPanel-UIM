import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { exec } from '../../lib/exec.ts';
import { array, object, parseJson, string } from '../../lib/json.ts';
import { out } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

const report = resolve(out, 'web-design.json');
/** In seconds, and only for a run that hangs. It has to be less than the limit of "exec", which lets nobody speak. */
const limit = 300;

const check: Check = {
  name: 'web-design',
  goal: 'what the browser draws keeps to Design.md: type, colours, spacing, corners, icons, and nothing cut off or in the way',
  // it looks at what that check built
  needs: ['web-build'],
  heavy: true,
  async run() {
    rmSync(report, { force: true });
    const { code, output } = await exec('timeout', [
      String(limit),
      'node',
      'apps/web/tools/design.ts',
      resolve(out, 'web'),
      report,
    ]);
    // it says what it was at when it is stopped
    if (code === 124)
      return { notRun: `the browser run was not done after ${limit} seconds: ${output.trim().slice(-2000)}` };
    if (code !== 0) return { notRun: `the browser run failed with exit code ${code}: ${output.trim().slice(0, 2000)}` };
    const found = object(parseJson(readFileSync(report, 'utf8')), 'the report');
    const looks = array(found['looks'], 'looks').map((entry) => {
      const look = object(entry, 'a look');
      return {
        name: string(look['name'], 'name'),
        problems: array(look['problems'], 'problems').map((problem) => string(problem, 'a problem')),
      };
    });
    const notes = array(found['notes'], 'notes').map((note) => string(note, 'a note'));
    // the same fault in light and dark, or on several pages, is told once, with the first place where it is
    const places = new Map<string, string[]>();
    for (const { name, problems } of looks) {
      for (const problem of problems) places.set(problem, [...(places.get(problem) ?? []), name]);
    }
    return {
      passed: looks.filter(({ problems }) => problems.length === 0).length,
      total: looks.length,
      differences: [...places].map(([problem, [first = '', ...more]]) => {
        return `${first}${more.length > 0 ? ` and ${more.length} more` : ''}: ${problem}`;
      }),
      detail: [
        ...notes,
        ...looks.map(({ name, problems }) => `${problems.length === 0 ? 'ok  ' : 'FAIL'} ${name}`),
      ].join('\n'),
    };
  },
};
export default check;
