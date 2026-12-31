import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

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
