import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { judge } from './judge.ts';

const folder = resolve(v2, 'recordings');

const check: Check = {
  name: 'recordings',
  goal: 'v2/recordings holds what the cases, the generator and the pinned old panel make, and nothing of the real world',
  needs: [],
  run() {
    const files = globSync('**/*.*', { cwd: folder }).sort();
    const { passed, total, differences, recordings, shown } = judge(
      new Map(files.map((file) => [file, readFileSync(resolve(folder, file), 'utf8')])),
    );
    const counts = [...shown].map(([name, count]) => `${name.padEnd(32)} ${count}`);
    return Promise.resolve({
      passed,
      total,
      differences,
      note: `${recordings} recordings; whether the old panel still answers so: v2/tools/reference/check-recordings.sh`,
      detail: `Recordings that show each case:\n${counts.join('\n')}`,
    });
  },
};
export default check;
