import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { readFile, writeFile } from '@panel/recorder';
import { v2 } from '../../lib/paths.ts';
import { judge, type Files } from './judge.ts';

const folder = resolve(v2, 'recordings');
const files: Files = new Map(
  globSync('**/*.*', { cwd: folder }).map((file) => [file, readFileSync(resolve(folder, file), 'utf8')]),
);
const ping = 'mod_mu-read/ping.txt';
const changed = (file: string, change: (text: string) => string): readonly string[] => {
  const text = files.get(file) ?? '';
  expect(change(text)).not.toBe(text);
  return judge(new Map([...files, [file, change(text)]])).differences;
};

test('the recordings as they are', () => {
  const { passed, total, differences } = judge(files);
  expect(differences).toEqual([]);
  expect(passed).toBe(total);
});

test('data of another generator or seed', () => {
  const { differences } = judge(files, 2);
  expect(differences).toContain(`${ping}: the generator makes other data now`);
  expect(differences).toContain('coverage.txt: it belongs to other recordings');
});

test('a file that was changed by hand', () => {
  expect(changed(ping, (text) => text.replace('about a node', 'about  a node'))).toEqual([
    'mod_mu-read/ping/ping: its case says something else now',
  ]);
  expect(changed(ping, (text) => text.replace('answer 200', 'answer 0200')).join()).toContain('not how the recorder');
  expect(changed(ping, (text) => text.replace('php = 8', 'php = 9')).join()).toContain('other versions');
  expect(changed(ping, (text) => text.replace('panel.example.com', ['panel', 'somebody', 'net'].join('.'))).join()).toContain(
    'a name that is not made up',
  );
});

test('a file, a recording or a reason that is missing', () => {
  expect(judge(new Map([...files].filter(([file]) => file !== ping))).differences).toEqual([
    `${ping}: the file is not there`,
    'the case "route-ping": no recording shows it',
  ]);
  const withoutLast = (text: string): string => {
    const { origin, recordings } = readFile(text);
    return writeFile({ origin, recordings: recordings.slice(0, -1) });
  };
  expect(changed('mod_mu-read/etag.txt', withoutLast)).toEqual([
    'mod_mu-read/etag/probe-config-any: it was not recorded',
  ]);
  expect(changed('not-covered.txt', (text) => text.replace(/^src\/Services\/DynamicRate.*\n/m, ''))).toEqual([
    'coverage.txt: src/Services/DynamicRate.php:16-26 did not run, and not-covered.txt does not say why',
  ]);
  expect(changed('not-covered.txt', (text) => `${text}src/Services/DynamicRate.php:37 no reason\n`)).toEqual([
    'coverage.txt: src/Services/DynamicRate.php:37 ran, and not-covered.txt says that it does not',
  ]);
});
