import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { array, isObject, object, parseJson, string } from '../../lib/json.ts';
import { v2 } from '../../lib/paths.ts';
import type { FromPhp } from './expected.ts';
import type { History } from './histories.ts';
import type { Judge } from './judge.ts';
import { markOf } from './questions.ts';

// What PHP answered once, in the files that ask-php.php writes.

function readAnswers(file: string): {
  readonly about: Readonly<Record<string, unknown>>;
  readonly lines: readonly unknown[];
} {
  const [first = '', ...lines] = readFileSync(resolve(import.meta.dirname, file), 'utf8')
    .trimEnd()
    .split('\n');
  const about = object(parseJson(first), 'the first line');
  // the answers are only right for the PHP that gave them
  const versions = object(parseJson(readFileSync(resolve(v2, 'tools/reference/versions.json'), 'utf8')), 'versions');
  if (about['php'] !== versions['php']) throw new Error(`${file} was written by another PHP than the reference has`);
  return { about, lines: lines.map(parseJson) };
}

/** What is asked about the made-up data again and again. */
export function readPhp(): FromPhp {
  const pairs = (file: string) => readAnswers(file).lines.map((line) => array(line, 'a question and its answer'));
  return {
    countries: new Map(pairs('names.txt').map(([name, code]) => [string(name, 'a name'), string(code, 'a country')])),
    rates: new Map(pairs('rates.txt').map(([what, rates]) => [string(what, 'a rate'), array(rates, 'the hours')])),
  };
}

const colours: Readonly<Record<string, string>> = { ok: 'green', slow: 'yellow', down: 'red', unknown: 'gray' };
const at = (value: unknown, ...names: readonly string[]): unknown =>
  names.reduce<unknown>((inner, name) => (isObject(inner) ? inner[name] : undefined), value);

/** How the old panel calls the state of now: what nothing is known about is broken for it. */
function nowInOldWords(line: unknown): unknown {
  const state = String(at(line, 'state'));
  return [state === 'unknown' || state === 'not_tested' ? 'red' : colours[state], at(line, 'latency_ms') ?? null];
}

/** As PHP calculates it, and not exactly: 41 of 80 are 51.2 % there. */
function shareOf(part: unknown, whole: unknown): number | null {
  if (typeof part !== 'number' || typeof whole !== 'number' || whole === 0) return null;
  const share = (part / whole) * 100;
  const below = Math.floor(share * 10 + 1e-9);
  return (share >= (below + 0.5) / 10 ? below + 1 : below) / 10;
}

/** The answer of the panel in the form in which ask-php.php writes that of the old one. */
function historyInOldWords(line: unknown): unknown {
  const cells = at(line, 'cells');
  const all = (Array.isArray(cells) ? cells : []).map((cell: unknown, index) => {
    const isLast = index === 95;
    const state = String(at(cell, 'state'));
    return [
      isLast && state === 'unknown' ? 'red' : colours[state],
      shareOf(at(cell, 'successes'), at(cell, 'attempts')),
      isLast ? null : at(cell, 'coverage_percent'),
    ];
  });
  return { available: at(line, 'availability_percent'), coverage: at(line, 'coverage_percent'), cells: all };
}

/** Cells that are the same stand there once, with their number in front. */
function unfold(history: unknown): unknown {
  const { cells, ...others } = object(history, 'a history');
  const all = array(cells, 'the cells').flatMap((entry) => {
    const [times, ...cell] = array(entry, 'a cell');
    return Array.from({ length: Number(times) }, () => cell);
  });
  return { ...others, cells: all };
}

const firstCells = (history: unknown, count: number): unknown => {
  const { cells, ...others } = object(history, 'a history');
  return { ...others, cells: array(cells, 'the cells').slice(0, count) };
};

interface Given {
  readonly list: unknown;
  readonly one: unknown;
}

/** Compares made-up days: what PHP said about each, and what the panel answers about it in the list and by itself. */
export function compareHistories(judge: Judge, days: readonly History[], given: readonly Given[]): void {
  const { about, lines } = readAnswers('histories.txt');
  judge.holds(about['histories'] === markOf(days), 'histories.txt answers other questions; make it anew');
  judge.holds(lines.length === days.length, `histories.txt has ${lines.length} days, and there are ${days.length}`);
  lines.forEach((line, index) => {
    const php = object(line, 'a day');
    const where = `day ${index + 1}`;
    const nodes = at(given[index]?.list, 'data');
    const inList: unknown = Array.isArray(nodes) ? nodes.find((node) => at(node, 'id') === php['node']) : undefined;
    const one = at(given[index]?.one, 'data');
    judge.equal(php['enabled'], at(one, 'enabled'), `${where}: enabled`);
    judge.equal(php['interval'], at(one, 'interval_seconds'), `${where}: the interval`);
    for (const [carrier, old] of Object.entries(object(php['carriers'], 'the carriers'))) {
      const place = `${where}, ${carrier}`;
      // a carrier that the group has no target for any more is not tested, whatever was measured before
      const isMeasured = days[index]?.targets.some((target) => target['carrier'] === carrier) ?? false;
      const own = at(one, 'carriers', carrier);
      const listed = at(inList, 'carriers', carrier);
      const isListed = isMeasured && php['current'] !== null;
      if (isListed) judge.equal(at(php['current'], carrier), nowInOldWords(listed), `${place} in the list`);
      else judge.equal('not_tested', at(listed, 'state'), `${place} in the list`);
      if (isMeasured) judge.equal(at(old, 'now'), nowInOldWords(own), `${place} now`);
      else judge.equal('not_tested', at(own, 'state'), `${place} now`);
      // the last cell says how it is now
      const cells = isMeasured ? 96 : 95;
      judge.equal(firstCells(unfold(at(old, 'history')), cells), firstCells(historyInOldWords(own), cells), place);
      const oldTargets = new Map(
        array(at(old, 'targets'), 'the targets').map((target) => [at(target, 'label'), target]),
      );
      for (const target of array(at(own, 'targets') ?? [], 'the targets')) {
        const label = at(target, 'label');
        const before = oldTargets.get(label);
        oldTargets.delete(label);
        if (before === undefined) {
          // the old panel leaves a target out until it was measured for the first time
          judge.equal(['unknown', 0], [at(target, 'state'), at(target, 'attempts')], `${place}, ${String(label)}`);
          continue;
        }
        const attempts = at(target, 'attempts');
        const success = attempts === 0 ? '—' : `${String(at(target, 'successes'))} / ${String(attempts)}`;
        const [state, latency] = array(nowInOldWords(target), 'the state of now');
        judge.equal(at(before, 'now'), [state, latency, success], `${place}, ${String(label)} now`);
        judge.equal(unfold(at(before, 'history')), historyInOldWords(target), `${place}, ${String(label)}`);
      }
      judge.holds(oldTargets.size === 0, `${place}: targets are missing: ${[...oldTargets.keys()].join(', ')}`);
    }
  });
}
