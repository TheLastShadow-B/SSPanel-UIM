// The last result of each check in this slot, for `panel status`.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { object, parseJson, string } from '../lib/json.ts';
import { out } from '../lib/paths.ts';
import { linesOf, problems, score } from './print.ts';
import type { Outcome } from './run.ts';

const resultFile = (name: string): string => resolve(out, 'results', `${name}.json`);
const detailFile = (name: string): string => resolve(out, `${name}.txt`);

export const commit = (): string => process.env['PANEL_COMMIT'] ?? 'unknown';

/** Removes what an earlier run left, so that nobody reads it as the result of this one. */
export function forget(names: readonly string[]): void {
  for (const name of names) {
    rmSync(resultFile(name), { force: true });
    rmSync(detailFile(name), { force: true });
  }
}

export function keep(outcome: Outcome, wholeCheck: boolean): void {
  const { check, state } = outcome;
  const detail = outcome.state === 'not run' ? '' : (outcome.report.detail ?? '');
  const text = [
    `${check.name}: ${(outcome.state === 'not run' ? undefined : outcome.report.heading) ?? check.goal}`,
    `${state} ${score(outcome)}, commit ${commit()}`,
    '',
    ...(outcome.state === 'not run' ? [] : (outcome.report.counts ?? [])),
    ...problems(outcome).flatMap((problem) => linesOf(problem, true)),
  ];
  writeFileSync(detailFile(check.name), `${[...text, '', detail].join('\n').trimEnd()}\n`);
  if (!wholeCheck) return;
  mkdirSync(resolve(out, 'results'), { recursive: true });
  writeFileSync(resultFile(check.name), JSON.stringify({ commit: commit(), state, score: score(outcome) }));
}

export function lastResult(name: string): { commit: string; state: string; score: string } | undefined {
  let text: string;
  try {
    text = readFileSync(resultFile(name), 'utf8');
  } catch {
    return undefined;
  }
  const what = `the result of ${name}`;
  const result = object(parseJson(text), what);
  return {
    commit: string(result['commit'], what),
    state: string(result['state'], what),
    score: string(result['score'], what),
  };
}
