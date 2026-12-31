import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { oldTexts, readOldTexts } from './old-texts.ts';
import { addresses, scan, scanFile } from './scan.ts';

test('the files are there, and hold public addresses', () => {
  const text = readOldTexts();
  expect(scan(text, []).length).toBeGreaterThan(0);
  expect(scan(text, [], new Set(addresses(text)))).toEqual([]);
});

test('a file that is missing is an error', () => {
  const folder = mkdtempSync(join(tmpdir(), 'panel-old-texts-'));
  try {
    for (const [index, file] of oldTexts.entries()) {
      expect(() => readOldTexts(folder)).toThrow('no such file');
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), String(index));
    }
    expect(readOldTexts(folder)).toBe('0\n1\n2\n3\n4');
  } finally {
    rmSync(folder, { recursive: true });
  }
});

const wrong = (file: string, text: string): readonly string[] =>
  scanFile(file, text, ['some-box'], new Set(addresses(readOldTexts())));
// put together here, because the check reads this file too
const [known, another] = [8, 9].map((last) => [8, 8, 8, last].join('.'));

test('they count for the recordings alone', () => {
  expect(wrong('v2/recordings/sub-clash/clash.txt', `- ${known}`)).toEqual([]);
  for (const file of ['v2/recordings.md', 'v2/docs/recordings.md', 'v2/tools/v2/recordings/a.txt', 'AGENTS.md']) {
    expect(wrong(file, `ok\n- ${known}`)).toEqual([`${file}:2 a public IPv4 address`]);
  }
});

test('they count for the profiles that the panel ships, and not beside them', () => {
  const feature = 'v2/apps/api/src/features/subscription';
  expect(wrong(`${feature}/profiles/clash.json`, `"${known}"`)).toEqual([]);
  for (const file of [`${feature}/clash.json`, `${feature}/profiles.ts`, `v2/apps/web/${feature}/profiles/a.json`]) {
    expect(wrong(file, `"${known}"`)).toEqual([`${file}:1 a public IPv4 address`]);
  }
  const file = `${feature}/profiles/clash.json`;
  expect(wrong(file, `"${another}"`)).toEqual([`${file}:1 a public IPv4 address`]);
});

test('everything else is refused in a recording too', () => {
  const file = 'v2/recordings/sub-clash/clash.txt';
  expect(wrong(file, `- ${another}`)).toEqual([`${file}:1 a public IPv4 address`]);
  expect(wrong(file, `- ${known}0`)).toEqual([`${file}:1 a public IPv4 address`]);
  expect(wrong(file, 'ssh some-box')).toEqual([`${file}:1 the SSH alias of a real machine`]);
  expect(wrong(file, ['-----BEGIN PRIVATE', ' KEY-----'].join(''))).toEqual([`${file}:1 a private key`]);
});
