import { readFileSync } from 'node:fs';
import type { Unit } from '@panel/db';
import { fromPhpJson, isPhpArray, phpAt, phpValues, type PhpArrayValue, type PhpValue } from '@panel/legacy';
import type { Profile, ProfileName } from './format.ts';

/** One of the fixed profiles that belong to the program. */
export function readShipped(name: string): PhpArrayValue {
  const value = fromPhpJson(readFileSync(new URL(`profiles/${name}.json`, import.meta.url), 'utf8'));
  if (!isPhpArray(value)) throw new TypeError(`the profile ${name} of the program cannot be read`);
  return value;
}

/** Checks a profile that somebody wrote. The message names the part, never what is in it. */
function profileFrom(name: ProfileName, part: (name: string) => PhpValue): Profile {
  const array = (which: string): PhpArrayValue => {
    const value = part(which);
    if (isPhpArray(value)) return value;
    throw new TypeError(`the profile ${name}: ${which} must be a JSON list or object`);
  };
  const groupIndexes = phpValues(array('group_indexes')).map((index) => {
    if (typeof index === 'string' || typeof index === 'number' || typeof index === 'bigint') return index;
    throw new TypeError(`the profile ${name}: group_indexes must hold whole numbers or texts`);
  });
  return { config: array('config'), groupIndexes, groupConfig: array('group_config') };
}

const shippedProfile = (name: ProfileName): Profile => {
  const parts = readShipped(name);
  return profileFrom(name, (part) => phpAt(parts, part));
};
const shipped: Readonly<Record<ProfileName, Profile>> = {
  clash: shippedProfile('clash'),
  stash: shippedProfile('stash'),
};

/** The profile that the operator wrote for this format, or the one that comes with the program. */
export async function profileOf(db: Unit, name: ProfileName): Promise<Profile> {
  const row = await db
    .selectFrom('app_profile')
    .select(['config', 'group_indexes', 'group_config'])
    .where('format', '=', name)
    .executeTakeFirst();
  if (!row) return shipped[name];
  const parts: Readonly<Record<string, string>> = row;
  return profileFrom(name, (part) => fromPhpJson(parts[part] ?? ''));
}
