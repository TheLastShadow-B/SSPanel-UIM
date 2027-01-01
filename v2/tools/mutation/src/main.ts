// node v2/tools/mutation/src/main.ts <part> [<piece of a file's name>] [--fresh]
// Changes the code of a part in every small way that Stryker knows, one change at a time, and says which changes no
// check notices. v2/docs/mutation.md says how to read the answer.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { install } from '../../../packages/cli/src/lib/install.ts';
import { out as allOut, root } from '../../../packages/cli/src/lib/paths.ts';
import { nameOf, type Change } from './changes.ts';
import { Kept } from './kept.ts';
import { compare, readList } from './list.ts';
import { tryOneByOne } from './one-by-one.ts';
import { filesOf, isTest, listFile, loadPart, partNames } from './part.ts';
import { runStryker, testSettings, writeTestSettings } from './stryker.ts';
import { copyWorkspace } from './workspace.ts';

const shown = 25;
const seconds = (since: number): string => `${Math.round((performance.now() - since) / 1000)} s`;

/** Says every minute how far the work is. A connection on which nothing is said for long gets closed. */
async function withPulse<T>(state: () => string, work: () => Promise<T>): Promise<T> {
  const timer = setInterval(() => {
    console.log(`  ${state()}`);
  }, 60_000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

/** The tests did not even start, or a test failed, or one did not come to an end. */
const isNoticed = ({ status, reason }: Change): boolean =>
  status === 'Killed' ||
  status === 'Timeout' ||
  (status === 'RuntimeError' && reason.startsWith('An error occurred outside of a test run'));

async function main(args: readonly string[]): Promise<number> {
  const fresh = args.includes('--fresh');
  const [name = '', piece = '', ...more] = args.filter((arg) => arg !== '--fresh');
  if (!partNames().includes(name) || more.length > 0 || piece.startsWith('-')) {
    console.error(`usage: node v2/tools/mutation/src/main.ts <part> [<piece of a file's name>] [--fresh]`);
    console.error(`parts: ${partNames().join(', ')}`);
    return 2;
  }
  const out = resolve(allOut, 'mutation', name);
  mkdirSync(out, { recursive: true });
  if (!(await install())) return 2;

  const part = await loadPart(name);
  const files = filesOf(part.code).filter((file) => !isTest(file) && file.includes(piece));
  if (files.length === 0) {
    console.error(`mutation: no file of the part "${name}" has "${piece}" in its name`);
    return 2;
  }
  const list = existsSync(listFile(name)) ? readList(readFileSync(listFile(name), 'utf8')) : [];
  const kept = await Kept.open(out, filesOf(part.tests), fresh);
  const temporary = mkdtempSync(join(tmpdir(), 'panel-mutation-'));
  try {
    const changed = join(temporary, 'changed');
    const copy = copyWorkspace(join(temporary, 'tests'));
    let start = performance.now();
    const all = await withPulse(
      () => `the tests are running (${seconds(start)})`,
      () => runStryker(part, files, { copy, changed, out, incremental: kept.incremental }),
    );
    if (all.length === 0) throw new Error('there is nothing to change in these files');
    console.log(`${all.length} changes in ${files.length} files were tried against the tests (${seconds(start)})`);

    const unnoticed = new Set(all.filter((change) => !isNoticed(change)));
    const byTests = all.length - unnoticed.size;
    const prepare = (copyOfV2: string): void => {
      writeTestSettings(part, copyOfV2);
    };
    const again = async (title: string, run: readonly string[], changes: readonly Change[]): Promise<number> => {
      const before = unnoticed.size;
      const key = (change: Change): string => `${title}\t${nameOf(change)}`;
      const open = changes.filter((change) => kept.second(key(change)) === undefined);
      start = performance.now();
      const places = { changed, copies: join(temporary, title.replaceAll(/\W+/g, '-')) };
      if (open.length > 0) {
        let done = 0;
        await withPulse(
          () => `${done} of ${open.length} were tried against ${title} (${seconds(start)})`,
          () =>
            tryOneByOne({ title, args: run, prepare }, open, files, places, (change, noticed) => {
              kept.keepSecond(key(change), noticed);
              done++;
            }),
        );
      }
      for (const change of changes) if (kept.second(key(change))) unnoticed.delete(change);
      console.log(`${open.length} of them were tried against ${title} (${seconds(start)})`);
      return before - unnoticed.size;
    };

    // Stryker lost the process that ran the tests, so it does not know what they say
    const lost = [...unnoticed].filter(({ status }) => status === 'RuntimeError');
    const vitest = ['node_modules/vitest/vitest.mjs', 'run', '--config', testSettings];
    const byTestsAgain = lost.length > 0 ? await again('the tests on their own', vitest, lost) : 0;

    const { secondCheck } = part;
    const title = secondCheck ? ['panel check', secondCheck.name, ...(secondCheck.args ?? [])].join(' ') : '';
    const bySecond = secondCheck
      ? await again(
          title,
          ['tools/mutation/src/run-check.ts', secondCheck.name, ...(secondCheck.args ?? [])],
          [...unnoticed],
        )
      : 0;

    const { unexplained, explained, stale } = compare(
      all,
      [...unnoticed],
      list.filter(({ file }) => piece === '' || files.includes(file)),
    );
    const problems = [
      ...unexplained.map((change) => `unnoticed: ${change.file}:${change.line}  ${change.place}\n    ${change.change}`),
      ...stale.map(({ line, why }) => `in the list, but ${why}: ${line.file}  ${line.place}\n    ${line.change}`),
    ];
    const ready = unexplained.map((change) => `${nameOf(change)}\t\n`).join('');
    writeFileSync(resolve(out, 'unexplained.txt'), ready);
    writeFileSync(resolve(out, 'problems.txt'), problems.map((problem) => `${problem}\n`).join(''));

    const count = (what: string, number: number): void => {
      console.log(`  ${what.padEnd(40)} ${number}`);
    };
    count('noticed by the tests', byTests + byTestsAgain);
    if (secondCheck) count(`noticed by ${title}`, bySecond);
    count('explained in the list', explained.length);
    count('neither', unexplained.length);
    for (const problem of problems.slice(0, shown)) console.log(problem);
    if (problems.length > shown) console.log(`and ${problems.length - shown} more`);
    if (problems.length > 0) console.log(`all of them, and lines for the list: ${relative(root, out)}`);
    const total = all.length + stale.length;
    const good = problems.length === 0;
    console.log(`RESULT mutation-${name} pass=${good} score=${total - problems.length}/${total}`);
    return good ? 0 : 1;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

process.exitCode = await main(process.argv.slice(2));
