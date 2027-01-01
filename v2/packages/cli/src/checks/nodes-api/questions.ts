/**
 * What PHP is asked for `panel check nodes-api`, and the moment of the made-up data. As a program it writes the
 * questions for ask-php.php to v2/.out; that file says how the answers are made anew.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeDataset, moment } from '@panel/dataset';
import { out } from '../../lib/paths.ts';
import { madeUpHistory, type History } from './histories.ts';
import { madeUpNames } from './names.ts';
import { brokenConfigs, ownNodes } from './own-rows.ts';
import { Tables, text } from './rows.ts';

export const seeds = [1, 2] as const;

/** One node for each, by number, with a group of its own. */
export const histories = (): readonly History[] =>
  Array.from({ length: 12 }, (_, which) => madeUpHistory(7, which, which + 1, which + 1, moment));

/** Says whether the answers belong to the histories that there are now. */
export const markOf = (all: readonly History[]): string =>
  createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 16);

/** The names of the nodes in the made-up data, and more than 2,000 others. */
const names = (): readonly string[] => [
  ...new Set([
    ...seeds.flatMap((seed) => new Tables(makeDataset(seed, 'small')).of('node').map((row) => text(row, 'name'))),
    ...ownNodes.map((row) => text(row, 'name')),
    ...brokenConfigs.map(([, name]) => name),
    ...madeUpNames(2514),
  ]),
];

/** Every setting of a rate that moves, with the kind of its curve. */
const rates = (): readonly (readonly [kind: string, settings: string])[] => {
  const rows = [
    ...seeds.flatMap((seed) => new Tables(makeDataset(seed, 'small')).of('node')),
    ...ownNodes.filter((row) => row['is_dynamic_rate'] !== undefined),
  ];
  const moving = rows.filter((row) => text(row, 'is_dynamic_rate') !== '0');
  const all = moving.map((row) => [text(row, 'dynamic_rate_type'), text(row, 'dynamic_rate_config')] as const);
  return [...new Map(all.map((one) => [one.join(' '), one])).values()];
};

if (import.meta.main) {
  const all = histories();
  const questions = { names: names(), rates: rates(), mark: markOf(all), histories: all };
  writeFileSync(resolve(out, 'nodes-api-questions.json'), JSON.stringify(questions));
  console.log(`${questions.names.length} names and ${all.length} histories`);
}
