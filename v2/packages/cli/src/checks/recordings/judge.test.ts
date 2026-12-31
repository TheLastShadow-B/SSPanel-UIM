import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { groups, readFile, writeFile, type Case } from '@panel/recorder';
import { v2 } from '../../lib/paths.ts';
import { readFiles, type Files } from './files.ts';
import { judge, type Rules } from './judge.ts';

const files: Files = readFiles(resolve(v2, 'recordings'));
const ping = 'mod_mu-read/ping.txt';

/** What is changed in these tests stands in the groups of the nodes. The others are long, and are read once, below. */
const some = {
  groups: groups.filter(({ name }) => !name.startsWith('sub-')),
  files: new Map([...files].filter(([file]) => !file.startsWith('sub-'))),
};
const always = new Set(judge(some.files, some).differences);
const judgeSome = (own: Files, rules: Rules = {}): readonly string[] =>
  judge(own, { ...some, ...rules }).differences.filter((text) => !always.has(text));
const changed = (file: string, change: (text: string) => string): readonly string[] => {
  const text = files.get(file) ?? '';
  expect(change(text)).not.toBe(text);
  return judgeSome(new Map([...some.files, [file, change(text)]]));
};

test('the recordings as they are', () => {
  const { passed, total, differences } = judge(files);
  expect(differences).toEqual([]);
  expect(passed).toBe(total);
});

test('data of another generator or seed', () => {
  const differences = judgeSome(some.files, { seed: 2 });
  expect(differences).toContain(`${ping}: the generator makes other data now`);
  expect(differences).toContain('coverage.txt: it belongs to other recordings');
});

const notWritten = 'it is not what the recorder wrote; checksums.txt has another checksum for it';

test.each<readonly [what: string, name: string, change: (text: string) => string]>([
  ['a body', 'ping/ping', (text) => text.replace('Pong? Pong!', 'Pong! Pong!')],
  ['a status', 'ping/ping', (text) => text.replace('answer 200', 'answer 204')],
  ['a tag', 'etag/users-first', (text) => text.replace(/(=== etag\/users-first\n[^]*?ETag: W\/")./, '$1_')],
  ['a client', 'access/ping-no-key', (text) => text.replace('client 127.0.0.1', 'client 127.0.0.2')],
])('%s that was changed by hand', (_, name, change) => {
  const [file = ''] = name.split('/');
  const found = changed(`mod_mu-read/${file}.txt`, change);
  expect(found).toContain(`mod_mu-read/${name}: ${notWritten}`);
});

test('a request that was changed by hand', () => {
  expect(changed(ping, (text) => text.replace('request GET /mod_mu/func/ping?', 'request GET /mod_mu/func/pong?'))).toEqual([
    `mod_mu-read/ping/ping: ${notWritten}`,
    'mod_mu-read/ping/ping: its case asks something else: "request GET /mod_mu/func/ping?key=reference-node-key", and here is "request GET /mod_mu/func/pong?key=reference-node-key"',
    'mod_mu-read/ping/ping: it says that it shows "route-ping", and it does not',
  ]);
});

test('a changed row that was changed by hand, and one that was taken out', () => {
  const [name, file] = ['mod_mu-write/detect-log/one', 'mod_mu-write/detect-log.txt'];
  const row = /(=== detect-log\/one\n[^]*?)(added detect_log id=4\n(?:\+ .*\n)+)/;
  expect(changed(file, (text) => text.replace(row, (_, before: string, rows: string) => before + rows.replace('list_id = 1', 'list_id = 2')))).toEqual([
    `${name}: ${notWritten}`,
  ]);
  expect(changed(file, (text) => text.replace(row, '$1changes nothing\n'))).toContain(`${name}: ${notWritten}`);
});

test('a case that was changed without recording again', () => {
  const change = (more: Partial<Case>): readonly string[] =>
    judgeSome(some.files, {
      groups: some.groups.map((group) => ({
        ...group,
        files: group.files.map((file) =>
          file.name === 'ping' ? { ...file, cases: (data) => file.cases(data).map((one) => ({ ...one, ...more })) } : file,
        ),
      })),
    });
  expect(change({})).toEqual([]);
  expect(change({ request: { method: 'GET', target: '/', headers: [], body: Buffer.alloc(0) } })).toEqual([
    'mod_mu-read/ping/ping: its case asks something else: "request GET /", and here is "request GET /mod_mu/func/ping?key=reference-node-key"',
  ]);
  expect(change({ clock: 1 })).toEqual(['mod_mu-read/ping/ping: its case has another clock']);
  expect(change({ settings: { traffic_log: '1' } })).toEqual(['mod_mu-read/ping/ping: its case has other settings']);
});

test('a request that is made from an earlier answer', () => {
  const found = changed('mod_mu-read/etag.txt', (text) =>
    text.replace(/(=== etag\/users-same\n[^]*?If-None-Match: W\/")./, '$1_'),
  );
  expect(found[1]).toMatch(/^mod_mu-read\/etag\/users-same: its case asks something else: "header If-None-Match: W/);
});

test('the list of checksums', () => {
  expect(changed('checksums.txt', (text) => text.replace(/^.* mod_mu-read\/ping\/ping\n/m, ''))).toEqual([
    'mod_mu-read/ping/ping: checksums.txt does not list it',
  ]);
  expect(changed('checksums.txt', (text) => `${text}0123456789abcdef mod_mu-read/ping/pong\n`)).toEqual([
    'mod_mu-read/ping/pong: checksums.txt lists it, and it is not there',
  ]);
  expect(changed('checksums.txt', (text) => text.replace(/^0*\w/m, 'x')).join()).toContain('checksums.txt: line');
  expect(changed('coverage.txt', (text) => text.replace(/^ran .*\n/m, ''))).toEqual([
    'coverage.txt: this is not how the recorder writes it',
  ]);
  expect(judgeSome(new Map([...some.files, ['mod_mu-read/notes', 'x']]))).toEqual([
    'mod_mu-read/notes: nothing makes this file',
  ]);
});

test('a file that was changed by hand', () => {
  expect(changed(ping, (text) => text.replace('about a node', 'about  a node'))).toEqual([
    `mod_mu-read/ping/ping: ${notWritten}`,
    'mod_mu-read/ping/ping: its case has another about',
  ]);
  expect(changed(ping, (text) => text.replace('answer 200', 'answer 0200')).join()).toContain('not how the recorder');
  expect(changed(ping, (text) => text.replace('php = 8', 'php = 9')).join()).toContain('other versions');
  expect(changed(ping, (text) => text.replace('panel.example.com', ['panel', 'somebody', 'net'].join('.'))).join()).toContain(
    'a name that is not made up',
  );
});

test('a file, a recording or a reason that is missing', () => {
  expect(judgeSome(new Map([...some.files].filter(([file]) => file !== ping)))).toEqual([
    `${ping}: the file is not there`,
    'the case "route-ping": no recording shows it',
  ]);
  const withoutLast = (text: string): string => {
    const { origin, recordings } = readFile(text);
    return writeFile({ origin, recordings: recordings.slice(0, -1) });
  };
  expect(changed('mod_mu-read/etag.txt', withoutLast)).toEqual([
    'mod_mu-read/etag/probe-config-any: it was not recorded',
    'mod_mu-read/etag/probe-config-any: checksums.txt lists it, and it is not there',
  ]);
  expect(changed('not-covered.txt', (text) => text.replace(/^src\/Services\/DynamicRate.*\n/m, ''))).toEqual([
    'coverage.txt: src/Services/DynamicRate.php:16-26 did not run, and not-covered.txt does not say why',
  ]);
  expect(changed('not-covered.txt', (text) => `${text}src/Services/DynamicRate.php:37 no reason\n`)).toEqual([
    'coverage.txt: src/Services/DynamicRate.php:37 ran, and not-covered.txt says that it does not',
  ]);
});
