import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exec } from './exec.ts';
import { root } from './paths.ts';

/**
 * Every file under these paths that .gitignore does not exclude, sorted, relative to the repository.
 * There is no .git folder on the test machine, so an empty repository made for the moment lends its
 * reading of .gitignore; to it, every file is a new one.
 */
export async function projectFiles(paths: readonly string[]): Promise<string[]> {
  const temporary = mkdtempSync(join(tmpdir(), 'panel-git-'));
  try {
    const git = async (...args: string[]): Promise<string> => {
      const { code, stdout, output } = await exec('git', args, {
        cwd: root,
        env: { GIT_DIR: temporary, GIT_WORK_TREE: root },
      });
      if (code !== 0) throw new Error(`git ${args[0] ?? ''} failed: ${output}`);
      return stdout;
    };
    await git('init', '--quiet');
    const list = await git('ls-files', '-z', '--others', '--exclude-standard', '--', ...paths);
    return list.split('\0').filter(Boolean).sort();
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

/** The folders and files that hold the compiler's settings, one for each part that needs its own. */
export async function compilerSettings(): Promise<string[]> {
  return (await projectFiles(['v2'])).filter((file) => /^v2\/((apps|packages)\/[^/]+\/)?tsconfig\.json$/.test(file));
}
