import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectFiles } from '../../lib/files.ts';
import { root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { readsSystemTime } from './scan.ts';

/** The one file that may read the system's time. */
const clock = 'v2/packages/core/src/clock/system-clock.ts';

const check: Check = {
  name: 'clock',
  goal: 'code in packages/core, apps/api and apps/worker gets the time from the injected clock',
  needs: [],
  async run() {
    const files = (await projectFiles(['v2/packages/core', 'v2/apps/api', 'v2/apps/worker'])).filter(
      (file) => /\.[cm]?[jt]sx?$/.test(file) && file !== clock,
    );
    const found = files.map((file) =>
      readsSystemTime(file, readFileSync(resolve(root, file), 'utf8')).map(
        ({ line, message }) => `${file}:${line} ${message}`,
      ),
    );
    return {
      passed: found.filter((lines) => lines.length === 0).length,
      total: files.length,
      differences: found.flat(),
    };
  },
};
export default check;
