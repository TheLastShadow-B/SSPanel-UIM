import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from '../../../packages/cli/src/lib/exec.ts';
import { array, isObject, number, object, parseJson, string } from '../../../packages/cli/src/lib/json.ts';
import { changesOf, type Change, type Mutant, type Position } from './changes.ts';
import type { Part } from './part.ts';

/** Others work on the test machine too. */
export const atOnce = 4;
export const testSettings = 'vitest.mutation.ts';

const installed = (name: string): string => fileURLToPath(import.meta.resolve(name));
const program = resolve(import.meta.dirname, '../node_modules/@stryker-mutator/core/bin/stryker.js');

export const limitMs = 2 * 60 * 60 * 1000;

interface Places {
  /** The copy of v2 that Stryker works in. */
  readonly copy: string;
  /** Where the changed files go, each with every change in it, switched off. */
  readonly changed: string;
  /** Where the report and what Stryker said go. */
  readonly out: string;
  readonly incremental: string;
}

/** Settings with which Vitest runs the tests of the part and no others, for the program in this copy of v2. */
export function writeTestSettings(part: Part, copy: string): void {
  writeFileSync(
    join(copy, testSettings),
    `import base from './vitest.config.ts';
export default { ...base, test: { ...base.test, include: ${JSON.stringify(part.tests)} } };
`,
  );
}

/** Tries every change in these files against the tests of the part. */
export async function runStryker(part: Part, files: readonly string[], places: Places): Promise<Change[]> {
  const { copy, changed, out, incremental } = places;
  writeTestSettings(part, copy);
  mkdirSync(changed, { recursive: true });
  const report = resolve(out, 'report.json');
  const settings = {
    testRunner: 'vitest',
    plugins: [installed('@stryker-mutator/vitest-runner')],
    vitest: { configFile: testSettings, related: false },
    mutate: files,
    concurrency: atOnce,
    // it works in a copy already; in a second one the packages of the workspace would lead back to the first
    inPlace: true,
    // runs when the changes are in the files
    buildCommand: `cp --parents ${files.join(' ')} ${changed}`,
    // Node and Vitest take the types out without looking at them
    disableTypeChecks: false,
    incremental: true,
    incrementalFile: incremental,
    reporters: ['json'],
    jsonReporter: { fileName: report },
    // a slow moment of the machine must not look like a test that hangs
    timeoutMS: 15_000,
    warnings: { slow: false },
    allowConsoleColors: false,
  };
  writeFileSync(join(copy, 'stryker.config.json'), JSON.stringify(settings));
  const { code, output } = await exec(process.execPath, [program, 'run', 'stryker.config.json'], {
    cwd: copy,
    limitMs,
    env: { PATH: [resolve(import.meta.dirname, '../bin'), process.env['PATH']].join(delimiter) },
  });
  writeFileSync(resolve(out, 'stryker.txt'), output);
  if (code !== 0) throw new Error(`Stryker failed with exit code ${code}: ${output.slice(-3000)}`);
  return readReport(readFileSync(report, 'utf8'), files);
}

const position = (value: unknown): Position => {
  const { line, column } = object(value, 'a position');
  return { line: number(line, 'line'), column: number(column, 'column') };
};

function readMutant(value: unknown): Mutant {
  const mutant = object(value, 'a change');
  const location = object(mutant['location'], 'location');
  const reason = mutant['statusReason'];
  return {
    id: string(mutant['id'], 'id'),
    status: string(mutant['status'], 'status'),
    replacement: string(mutant['replacement'], 'replacement'),
    start: position(location['start']),
    end: position(location['end']),
    reason: typeof reason === 'string' ? reason : '',
  };
}

/** The report also holds files of earlier runs; only those that were asked for count. */
function readReport(text: string, files: readonly string[]): Change[] {
  const found = object(object(parseJson(text), 'the report')['files'], 'files');
  return files.flatMap((file) => {
    const content = found[file];
    // a file without anything to change, such as one that only exports
    if (!isObject(content)) return [];
    return changesOf(file, string(content['source'], 'source'), array(content['mutants'], 'mutants').map(readMutant));
  });
}
