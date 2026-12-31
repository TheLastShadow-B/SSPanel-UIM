import { expect, test } from 'vitest';
import { compare, gitHash, readList } from './compare.ts';

const text = Buffer.from('hello\n');
// what `git hash-object` prints for a file with this content
const hash = 'ce013625030ba8dba906f756967f9e9ca394464a';
const list = readList(`100644 blob ${hash}\tapp/a b.php\n100755 blob ${hash}\txcat\n`);

test('gives a file the same name as git does', () => {
  expect(gitHash(text)).toBe(hash);
});

test('finds nothing when every file is as listed', () => {
  expect(compare(list, ['app/a b.php', 'xcat'], () => text)).toEqual([]);
});

test('finds a changed, a missing and a new file', () => {
  const read = (path: string): Buffer | undefined => (path === 'xcat' ? undefined : Buffer.from('hello'));
  expect(compare(list, ['app/a b.php', 'app/new.php'], read)).toEqual([
    'app/a b.php is changed',
    'xcat is missing',
    'app/new.php is new',
  ]);
});

test('refuses a list it cannot read', () => {
  expect(() => readList('something else')).toThrow('cannot read this line');
});
