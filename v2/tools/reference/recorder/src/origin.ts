import { readFileSync } from 'node:fs';
import type { Size } from '@panel/dataset';

/** The size of the dataset that recordings are made from. */
export const size: Size = 'small';

/** The seed of the recordings in v2/recordings. */
export function committedSeed(): number {
  return Number(readFileSync(new URL('../seed', import.meta.url), 'utf8').trim());
}

/** The commit of the old panel, and the version of everything that it runs on. */
export function readVersions(): { readonly commit: string; readonly versions: Readonly<Record<string, string>> } {
  const read: unknown = JSON.parse(readFileSync(new URL('../../versions.json', import.meta.url), 'utf8'));
  if (typeof read !== 'object' || read === null) throw new Error('versions.json holds no versions');
  const all = Object.fromEntries(Object.entries(read).map(([name, value]) => [name, String(value)]));
  const { commit = '', ...versions } = all;
  return { commit, versions };
}
