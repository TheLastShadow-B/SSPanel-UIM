import { createHash } from 'node:crypto';
import { globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exec } from './exec.ts';
import { out, v2 } from './paths.ts';

const stamp = resolve(v2, 'node_modules/.panel-installed');

const read = (file: string): string => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

/** Everything that decides what is installed. A package.json counts, so that one without its lock file is noticed. */
function wanted(): string {
  const hash = createHash('sha256');
  // where the packages are says the list `packages` of the workspace file
  const folders = [...read(resolve(v2, 'pnpm-workspace.yaml')).matchAll(/^ {2}- (\S+)$/gm)].map(([, folder]) => folder);
  const files = globSync(
    [
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'package.json',
      ...folders.map((folder) => `${folder ?? ''}/package.json`),
    ],
    { cwd: v2 },
  );
  for (const file of files.sort()) hash.update(`${file}\0${read(resolve(v2, file))}\0`);
  return hash.digest('hex');
}

/** Installs the packages when what is installed is not what the lock file says. Returns whether they are there. */
export async function install(): Promise<boolean> {
  const want = wanted();
  if (read(stamp) === want) return true;
  rmSync(stamp, { force: true });
  const { code, output } = await exec('pnpm', ['install', '--frozen-lockfile']);
  writeFileSync(resolve(out, 'install.txt'), output);
  if (code === 0) {
    writeFileSync(stamp, want);
    return true;
  }
  console.error(output.trimEnd().split('\n').slice(-15).join('\n'));
  console.error('panel: the packages could not be installed; all of the output is in v2/.out/install.txt');
  console.error('panel: v2/docs/structure.md, "Packages", says how to renew the lock file');
  return false;
}
