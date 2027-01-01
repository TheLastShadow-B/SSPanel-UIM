import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { isObject, parseJson } from '../../lib/json.ts';
import { root } from '../../lib/paths.ts';
import { groups, handedOn, harmless, secret, webAddress } from './harmless.ts';
import { ownNodes } from './own-rows.ts';
import { text } from './rows.ts';

/** In which variable the old panel keeps which group. */
const variables: Readonly<Record<string, string>> = {
  custom: '',
  node_custom_config: '',
  reality: 'reality-opts',
  hy2_opts: 'Hy2Opts',
  ws_opts: 'ws-opts',
  grpc_opts: 'grpc-opts',
  plugin_option: 'plugin_option',
};

/** Every place that the subscriptions of the old panel read. */
function readBySubscriptions(): readonly string[] {
  const folder = resolve(root, 'src/Services/Subscribe');
  const source = readdirSync(folder)
    .map((file) => readFileSync(resolve(folder, file), 'utf8'))
    .join('\n');
  return [...source.matchAll(/\$(\w+)((?:\['[\w-]+'\])+)/g)].flatMap(([, variable = '', names = '']) => {
    const group = variables[variable];
    if (group === undefined) return [];
    return [[...(group === '' ? [] : [group]), ...names.slice(2, -2).split("']['")].join('/')];
  });
}

const isUnder = (place: string, other: string): boolean => place === other || place.startsWith(`${other}/`);

test('whatever the subscriptions read is known to be harmless, or to be secret', () => {
  const read = readBySubscriptions();
  expect(new Set(read).size).toBeGreaterThan(40);
  const isKnown = (place: string): boolean =>
    harmless.has(place) || groups.has(place) || [...secret, ...handedOn].some((other) => isUnder(place, other));
  expect(read.filter((place) => !isKnown(place))).toEqual([]);
});

test('nothing is both', () => {
  expect([...secret, webAddress].filter((place) => harmless.has(place) || groups.has(place))).toEqual([]);
});

test('the made-up nodes have a value at each of these places', () => {
  const settings = ownNodes.flatMap((row): readonly unknown[] =>
    typeof row['custom_config'] === 'string' ? [parseJson(text(row, 'custom_config'))] : [],
  );
  const has = (value: unknown, [name, ...others]: readonly string[]): boolean =>
    name === undefined || (isObject(value) && Object.hasOwn(value, name) && has(value[name], others));
  const all = [...harmless, ...secret, ...groups, webAddress];
  expect(all.filter((place) => !settings.some((one) => has(one, place.split('/'))))).toEqual([]);
});
