import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Where a key of the old configuration is in the new panel. */
export type Place =
  | { readonly key: string } // of the start configuration
  | { readonly setting: string } // a row of the table `config`
  | { readonly missing: string }; // nowhere, and why

/** By the name of the old key. */
export type Places = ReadonlyMap<string, Place>;

const documentation = resolve(import.meta.dirname, '../../../../docs/configuration.md');

function placeOf(cell: string): Place {
  const [, key] = /^`(PANEL_\w+)`$/.exec(cell) ?? [];
  if (key !== undefined) return { key };
  const [, setting] = /^database setting `(\w+)`$/.exec(cell) ?? [];
  if (setting !== undefined) return { setting };
  if (cell === 'no longer needed') return { missing: 'the new panel has no such setting' };
  return { missing: `docs/configuration.md says "${cell}": the task that builds it writes there what it is called` };
}

/** Reads the last table of docs/configuration.md, which has a row for every key of the old panel. */
export function readPlaces(text = readFileSync(documentation, 'utf8')): Places {
  const [, table = ''] = text.split(/^## Where each key of the old panel went$/m);
  const rows = [...table.matchAll(/^\| `(\w+)` \| ([^|]+) \|/gm)];
  if (rows.length === 0) throw new Error('docs/configuration.md does not say where the keys of the old panel went');
  return new Map(rows.map(([, old = '', cell = '']) => [old, placeOf(cell.trim())]));
}

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const plain = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

/** Values for the new panel. */
export interface Settings {
  readonly keys: Readonly<Record<string, string>>;
  readonly settings: Readonly<Record<string, string>>;
}

/** A state that the new panel cannot be put into. */
export class PlaceError extends Error {
  override readonly name = 'PlaceError';
}

/**
 * Carries values of the old configuration, written as JSON, over to where the new panel looks for them. In the table
 * `config` they are written as the old panel writes its own settings there: yes is 1, no is 0, and a list is JSON.
 */
export function carryOver(places: Places, values: Readonly<Record<string, string>>): Settings {
  const keys: Record<string, string> = {};
  const settings: Record<string, string> = {};
  for (const [old, json] of Object.entries(values)) {
    const place = places.get(old) ?? {
      missing: 'docs/configuration.md does not have this key, and new-panel.ts does not say where it went',
    };
    const value: unknown = JSON.parse(json);
    if ('missing' in place) throw new PlaceError(`${old} = ${json} cannot be set: ${place.missing}`);
    if ('key' in place) keys[place.key] = isList(value) ? value.map(plain).join(',') : plain(value);
    else settings[place.setting] = typeof value === 'boolean' ? (value ? '1' : '0') : plain(value);
  }
  return { keys, settings };
}
