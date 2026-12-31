import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectFiles } from '../../lib/files.ts';
import { root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';
import { scan } from './scan.ts';

const check: Check = {
  name: 'private',
  goal: 'no public address, private key or SSH alias in v2/ and the new top-level files; use example.com and 192.0.2.x',
  needs: [],
  async run() {
    const alias = process.env['PANEL_HOST'];
    const files = await projectFiles(['v2', 'AGENTS.md', 'CLAUDE.md', '.github/workflows/v2.yml']);
    const found = files.map((file) =>
      // the first line is the file's own name, which counts too
      scan(`${file}\n${readFileSync(resolve(root, file), 'latin1')}`, alias ? [alias] : []).map(
        ({ line, kind }) => `${file}:${line - 1} ${kind}`,
      ),
    );
    return {
      passed: found.filter((lines) => lines.length === 0).length,
      total: files.length,
      differences: found.flat(),
      ...(alias ? {} : { note: 'PANEL_HOST is not set, so no SSH alias was looked for' }),
    };
  },
};
export default check;
