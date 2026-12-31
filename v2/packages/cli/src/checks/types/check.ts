import { relative, resolve } from 'node:path';
import { tool } from '../../lib/exec.ts';
import { compilerSettings, projectFiles } from '../../lib/files.ts';
import { root } from '../../lib/paths.ts';
import type { Check } from '../../runner/check.ts';

const check: Check = {
  name: 'types',
  goal: 'every TypeScript file is covered by a tsconfig.json and has no type error',
  needs: [],
  heavy: true,
  async run() {
    const settings = await compilerSettings();
    const runs = await Promise.all(
      settings.map((file) => tool('tsc', ['--project', resolve(root, file), '--pretty', 'false', '--listFiles'])),
    );
    const covered = new Set<string>();
    const errors: string[] = [];
    const wrong = new Set<string>();
    runs.forEach(({ code, output }, index) => {
      let found = 0;
      for (const line of output.split('\n')) {
        if (line.startsWith('/')) {
          covered.add(relative(root, line));
          continue;
        }
        const error =
          /^(\S.*?)(?:\((\d+),\d+\))?: error (TS\d+: .*)$/.exec(line) ?? /^()()error (TS\d+: .*)$/.exec(line);
        if (!error) continue;
        found++;
        const [, path = '', at = '', message = ''] = error;
        // the compiler names files relative to the folder it runs in
        const file = path ? `v2/${path}` : (settings[index] ?? '');
        wrong.add(file);
        errors.push(`${file}${at ? `:${at}` : ''} ${message}`);
      }
      if (code !== 0 && found === 0) {
        const file = settings[index] ?? '';
        wrong.add(file);
        errors.push(`${file} the compiler failed with exit code ${code}`);
      }
    });

    const files = await projectFiles(['v2']);
    const typed = files.filter((file) => /\.[cm]?tsx?$/.test(file));
    for (const file of typed) {
      if (covered.has(file)) continue;
      wrong.add(file);
      errors.push(`${file} no tsconfig.json covers this file`);
    }
    const untyped = files.filter((file) => /^v2\/(apps|packages)\/.*\.[cm]?jsx?$/.test(file));
    for (const file of untyped) {
      wrong.add(file);
      errors.push(`${file} plain JavaScript has no types; write TypeScript`);
    }
    const all = new Set([...settings, ...typed, ...untyped, ...wrong]);
    return {
      passed: all.size - wrong.size,
      total: all.size,
      differences: errors,
      detail: runs.map(({ output }) => output.replaceAll(/^\/.*\n/gm, '')).join('\n'),
    };
  },
};
export default check;
