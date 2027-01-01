import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { exec } from '../../../packages/cli/src/lib/exec.ts';
import type { Change } from './changes.ts';
import { atOnce } from './stryker.ts';
import { copyWorkspace } from './workspace.ts';

const switchedBy = 'g.process.env.__STRYKER_ACTIVE_MUTANT__';

/** The file that Stryker made, with this one change switched on for every program that loads it. */
export function switchOn(text: string, id: string): string {
  if (!text.includes(switchedBy)) throw new Error('the changed file has no switch; has Stryker changed its form?');
  return text.replaceAll(switchedBy, JSON.stringify(id));
}

interface Command {
  /** For messages. */
  readonly title: string;
  /** Node's arguments. They are run in the folder v2 of the copy. */
  readonly args: readonly string[];
  /** Puts what the command needs besides the workspace into a copy of it, which is the folder v2. */
  readonly prepare?: (copy: string) => void;
}

/**
 * Runs a command once for each change, in copies of the workspace, and tells which ones made it fail. At first it has
 * to pass with every change in place and none switched on.
 */
export async function tryOneByOne(
  command: Command,
  changes: readonly Change[],
  files: readonly string[],
  folders: { readonly changed: string; readonly copies: string },
  found: (change: Change, noticed: boolean) => void,
): Promise<void> {
  const changed = (file: string): string => readFileSync(join(folders.changed, file), 'utf8');
  const run = (copy: string, limitMs: number): ReturnType<typeof exec> =>
    exec(process.execPath, command.args, { cwd: copy, limitMs });

  const newCopy = (name: string): string => {
    const copy = copyWorkspace(join(folders.copies, name));
    command.prepare?.(copy);
    return copy;
  };
  const first = newCopy('0');
  const plain = new Map(files.map((file) => [file, readFileSync(join(first, file), 'utf8')]));
  const put = (copy: string, file: string, text: string): void => {
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    writeFileSync(join(copy, file), text);
  };
  for (const file of files) put(first, file, changed(file));
  const start = performance.now();
  const { code, output } = await run(first, 20 * 60 * 1000);
  if (code !== 0) throw new Error(`${command.title} does not pass without a change: ${output.slice(-3000)}`);
  for (const [file, text] of plain) put(first, file, text);
  const limitMs = 30_000 + 5 * (performance.now() - start);

  const waiting = [...changes];
  const work = async (copy: string): Promise<void> => {
    for (let change = waiting.shift(); change; change = waiting.shift()) {
      const { file, id } = change;
      put(copy, file, switchOn(changed(file), id));
      // one that hangs is stopped, and that is noticed too
      const passed = await run(copy, limitMs).then(
        (finished) => finished.code === 0,
        () => false,
      );
      put(copy, file, plain.get(file) ?? '');
      found(change, !passed);
    }
  };
  const copies = Array.from({ length: Math.min(atOnce, changes.length) }, (_, index) =>
    index === 0 ? first : newCopy(String(index)),
  );
  await Promise.all(copies.map(work));
}
