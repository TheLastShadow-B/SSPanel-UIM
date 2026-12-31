import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readPlaces, type Place, type Places } from './panel/places.ts';
import type { Subject } from './replay.ts';

const api = resolve(import.meta.dirname, '../../../apps/api');

/** The three old keys of a profile, whose names are not in the table of the documentation: they had a file of their own. */
function profilePlaces(old: string, profile: string): readonly (readonly [old: string, place: Place])[] {
  const file = resolve(api, `src/features/subscription/profiles/${profile}.json`);
  const parts: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof parts !== 'object' || parts === null) throw new TypeError(`${file} holds no profile`);
  const shipped = Object.fromEntries(Object.entries(parts).map(([part, value]) => [part, JSON.stringify(value)]));
  return [
    [`${old}_Config`, { profile, part: 'config', shipped }],
    [`${old}_Group_Indexes`, { profile, part: 'group_indexes', shipped }],
    [`${old}_Group_Config`, { profile, part: 'group_config', shipped }],
  ];
}

/** Where every key of the old configuration went. */
export const newPlaces = (): Places =>
  new Map([...readPlaces(), ...profilePlaces('Clash', 'clash'), ...profilePlaces('Stash', 'stash')]);

/**
 * The server of apps/api, as a program of its own. Its start for development is the delivered program with a clock that
 * a file moves. Nothing in the new panel runs jobs yet; whoever builds that names its program here.
 */
export const newPanel = (): Subject => ({
  title: 'the new panel',
  isNewPanel: true,
  server: resolve(api, 'dev/main.ts'),
  places: newPlaces(),
});
