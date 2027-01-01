import { cpSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { root, v2 } from '../../../packages/cli/src/lib/paths.ts';

const packages = resolve(v2, 'node_modules');
const left = [packages, resolve(v2, '.out')];

/**
 * Makes a copy of v2 in which the code can be changed, and returns where its v2 is. The installed packages are shared.
 * The links between the packages of the workspace are relative, so in the copy they lead to the copy.
 */
export function copyWorkspace(to: string): string {
  const copy = join(to, 'v2');
  mkdirSync(to, { recursive: true });
  cpSync(v2, copy, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (from) => !left.some((folder) => from === folder || from.startsWith(folder + sep)),
  });
  symlinkSync(packages, join(copy, 'node_modules'));
  mkdirSync(join(copy, '.out'));
  // a check may read the old panel
  for (const name of readdirSync(root)) if (name !== 'v2') symlinkSync(join(root, name), join(to, name));
  return copy;
}
