import { readFileSync } from 'node:fs';
import { testDatabase } from '@panel/db/testing';
import { fromPhpJson, isPhpArray, phpValues, toPhpJson } from '@panel/legacy';
import { beforeEach, expect, test } from 'vitest';
import type { ProfileName } from './format.ts';
import { profileOf } from './profile.ts';

const { database } = await testDatabase();
const db = database.unit();
beforeEach(async () => {
  await db.deleteFrom('app_profile').execute();
});
const put = (format: ProfileName, more: Partial<Record<'config' | 'group_indexes' | 'group_config', string>> = {}) =>
  db
    .insertInto('app_profile')
    .values({ format, config: '{"own":1}', group_indexes: '[0]', group_config: '{}', ...more })
    .execute();
/** Its parts as JSON. */
const partsOf = async (name: ProfileName): Promise<string> => {
  const { config, groupIndexes, groupConfig } = await profileOf(db, name);
  return toPhpJson([config, groupIndexes, groupConfig]);
};

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

/** Every name and value that the old panel has in its settings for a format, in the order in which they are written. */
function inOldPanel(file: string, format: string): readonly string[] {
  const source = read(`../../../../../../config/${file}`).replaceAll(/^\s*\/\/.*$/gm, '');
  // the one function in there, which writes down where a list of rules is
  const [, list = ''] = /\$stash_mrs = [^[]*\[(.*?)\n\];/s.exec(source) ?? [];
  const written = source.replaceAll(/\$stash_mrs\('(.*?)', '(.*?)'\)/g, (_, behavior: string, path: string) =>
    list.replace('$behavior', `'${behavior}'`).replace("' . $path", `${path}'`),
  );
  const settings = [...written.matchAll(/^\$_ENV\['(\w+)'\] = (\[\]|\[.*?\n\]);/gms)];
  return ['Config', 'Group_Indexes', 'Group_Config'].flatMap((part) => {
    const [, , values] = settings.find(([, name]) => name === `${format}_${part}`) ?? [];
    if (values === undefined) throw new Error(`${file} has no ${format}_${part}`);
    return [
      part.toLowerCase(),
      ...[...values.matchAll(/'(.*?)'|\b(?:\d+|true|false)\b/g)].map(([all, text]) => text ?? all),
    ];
  });
}

test.each([
  ['clash', 'clash-verge.php', 'Clash'],
  ['stash', 'appprofile.php', 'Stash'],
])('the profile %s comes from config/%s, which the old panel reads', (name, file, format) => {
  const profile = read(`profiles/${name}.json`);
  const found = [...profile.matchAll(/"(.*?)"|\b(?:\d+|true|false)\b/g)].map(([all, text]) => text ?? all);
  expect(found.length).toBeGreaterThan(100);
  expect(found).toEqual(inOldPanel(file, format));
});

test.each(['clash', 'stash'] as const)(
  '%s gets what the operator wrote for it, and else its own profile',
  async (name) => {
    const own = fromPhpJson(read(`profiles/${name}.json`));
    const shipped = toPhpJson(isPhpArray(own) ? phpValues(own) : null);
    expect(shipped.length).toBeGreaterThan(1000);
    expect(await partsOf(name)).toBe(shipped);
    // what stands there for the other format changes nothing
    await put(name === 'clash' ? 'stash' : 'clash');
    expect(await partsOf(name)).toBe(shipped);
    await put(name, { config: '{"b":1,"a":{}}', group_indexes: '[0,"x",9007199254740993]', group_config: '{"c":[]}' });
    expect(await partsOf(name)).toBe('[{"b":1,"a":[]},[0,"x",9007199254740993],{"c":[]}]');
  },
);

test('a profile that is broken fails, and the error names the part and not what is in it', async () => {
  for (const [part, text, wrong] of [
    ['config', '"canary"', 'config must be a JSON list or object'],
    ['group_indexes', '7', 'group_indexes must be a JSON list or object'],
    ['group_config', 'null', 'group_config must be a JSON list or object'],
    ['group_indexes', '[0,null]', 'group_indexes must hold whole numbers or texts'],
    ['group_indexes', '[["canary"]]', 'group_indexes must hold whole numbers or texts'],
  ] as const) {
    await db.deleteFrom('app_profile').execute();
    await put('stash', { [part]: text });
    await expect(profileOf(db, 'stash')).rejects.toThrow(new TypeError(`the profile stash: ${wrong}`));
  }
});
