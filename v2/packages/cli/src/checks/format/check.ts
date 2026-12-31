import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { check as isFormatted, format, getFileInfo, resolveConfig } from 'prettier';
import { exec } from '../../lib/exec.ts';
import { projectFiles } from '../../lib/files.ts';
import { out, root, v2 } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

// Markdown is left out: formatting realigns a whole table when one row changes, and then parallel edits collide.
const formatted = /\.([cm]?[jt]sx?|css|html|json|ya?ml)$/;
const patch = resolve(out, 'format.patch');

const check: Check = {
  name: 'format',
  goal: 'every code and settings file is formatted the way prettier writes it',
  needs: [],
  async run() {
    rmSync(patch, { force: true });
    const temporary = mkdtempSync(join(tmpdir(), 'panel-format-'));
    const differences: string[] = [];
    let total = 0;
    try {
      for (const file of (await projectFiles(['v2'])).filter((name) => formatted.test(name))) {
        const path = resolve(root, file);
        const info = await getFileInfo(path, { ignorePath: resolve(v2, '.prettierignore') });
        if (info.ignored || info.inferredParser === null) continue;
        total++;
        const text = readFileSync(path, 'utf8');
        const options = { ...(await resolveConfig(path)), filepath: path };
        try {
          if (await isFormatted(text, options)) continue;
          differences.push(`${file} is not formatted`);
          for (const [side, content] of Object.entries({ a: text, b: await format(text, options) })) {
            const copy = join(temporary, side, file);
            mkdirSync(dirname(copy), { recursive: true });
            writeFileSync(copy, content);
          }
        } catch (error) {
          differences.push(`${file} cannot be read: ${String(error)}`);
        }
      }
      if (differences.length === 0) return { passed: total, total, differences };
      const { stdout } = await exec('git', ['diff', '--no-index', '--no-prefix', 'a', 'b'], { cwd: temporary });
      writeFileSync(patch, stdout);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
    return {
      passed: total - differences.length,
      total,
      differences: ['to fix: git apply v2/.out/format.patch', ...differences],
    };
  },
};
export default check;
