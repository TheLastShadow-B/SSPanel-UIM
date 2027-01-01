import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectFiles } from '../../../packages/cli/src/lib/files.ts';
import { array, isObject, object, parseJson, string } from '../../../packages/cli/src/lib/json.ts';
import { root } from '../../../packages/cli/src/lib/paths.ts';
import { isTest } from './part.ts';

/** The title of the run that tries changes against the tests once more, without Stryker. */
export const onTheirOwn = 'the tests on their own';

/** What a run leaves for the next one. */
interface State {
  /** Everything that an old result depends on, except the tests. */
  readonly code: string;
  readonly tests: string;
  /** What the second check said about a change, by the name of the change. */
  readonly second: ReadonlyMap<string, boolean>;
}

const notRelevant = /^v2\/(docs\/|tools\/mutation\/parts\/[^/]+\/unnoticed\.txt$)|\.md$/;

function hashOf(files: readonly string[]): string {
  const hash = createHash('sha256');
  for (const file of files)
    hash
      .update(`${file}\0`)
      .update(readFileSync(resolve(root, file)))
      .update('\0');
  return hash.digest('hex');
}

function readState(file: string): State | undefined {
  try {
    const state = object(parseJson(readFileSync(file, 'utf8')), 'the state');
    const second = new Map(
      Object.entries(object(state['second'], 'second')).map(([name, value]) => [name, value === true]),
    );
    return { code: string(state['code'], 'code'), tests: string(state['tests'], 'tests'), second };
  } catch {
    return undefined;
  }
}

/**
 * Code that runs while a module is loaded belongs to no test, so Stryker does not see that a new test could notice a
 * change there. Those that were not noticed are taken out of its file, and it tries them again.
 */
function forgetStatic(file: string): void {
  const report = object(parseJson(readFileSync(file, 'utf8')), 'the report');
  const files = Object.entries(object(report['files'], 'files')).map(([name, value]) => {
    const content = object(value, name);
    const mutants = array(content['mutants'], 'mutants').filter(
      (mutant) => !isObject(mutant) || mutant['static'] !== true || mutant['status'] === 'Killed',
    );
    return [name, { ...content, mutants }];
  });
  writeFileSync(file, JSON.stringify({ ...report, files: Object.fromEntries(files) as unknown }));
}

/**
 * The results of the last run that still hold. When only tests have changed, Stryker finds out which changes to try
 * again. When anything else has changed, all of them are tried: a result can depend on code in another file.
 */
export class Kept {
  /** Stryker's own memory. */
  readonly incremental: string;
  readonly #file: string;
  readonly #hashes: { readonly code: string; readonly tests: string };
  readonly #second: Map<string, boolean>;

  private constructor(folder: string, hashes: { code: string; tests: string }, second: Map<string, boolean>) {
    this.incremental = resolve(folder, 'incremental.json');
    this.#file = resolve(folder, 'kept.json');
    this.#hashes = hashes;
    this.#second = second;
  }

  /** `tests` are the tests of the part, relative to v2. Those of other parts make no difference to it. */
  static async open(folder: string, tests: readonly string[], fresh: boolean): Promise<Kept> {
    const files = (await projectFiles(['v2'])).filter((file) => !notRelevant.test(file));
    const hashes = {
      code: hashOf(files.filter((file) => !isTest(file))),
      tests: hashOf(tests.map((file) => `v2/${file}`)),
    };
    const old = fresh ? undefined : readState(resolve(folder, 'kept.json'));
    const holds = old?.code === hashes.code;
    // what the tests said no longer holds when they have changed
    const second = [...(holds ? old.second : [])].filter(
      ([name]) => old?.tests === hashes.tests || !name.startsWith(onTheirOwn),
    );
    const kept = new Kept(folder, hashes, new Map(second));
    if (!holds) rmSync(kept.incremental, { force: true });
    else if (old.tests !== hashes.tests && existsSync(kept.incremental)) forgetStatic(kept.incremental);
    kept.#write();
    return kept;
  }

  second(name: string): boolean | undefined {
    return this.#second.get(name);
  }

  keepSecond(name: string, noticed: boolean): void {
    this.#second.set(name, noticed);
    this.#write();
  }

  #write(): void {
    writeFileSync(this.#file, JSON.stringify({ ...this.#hashes, second: Object.fromEntries(this.#second) }));
  }
}
