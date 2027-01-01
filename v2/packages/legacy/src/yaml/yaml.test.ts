import { expect, test } from 'vitest';
import type { PhpValue } from '../value/value.ts';
import { toPhpYaml } from './yaml.ts';

// Most of what PHP prints is in the cases of `panel check legacy`. These are answers of PHP 8.4.29 with yaml 2.3.0 to
// what the cases leave out.

/** What stands between the marks of the document. */
const written = (value: PhpValue): string => toPhpYaml(value).slice('---\n'.length, -'\n...\n'.length);

test('a key with any kind of line break gets a line of its own', () => {
  expect(written({ 'a\rb': 1 })).toBe(String.raw`? "a\rb"` + '\n: 1');
  expect(written({ 'a\u0085b': 1 })).toBe(String.raw`? "a\Nb"` + '\n: 1');
});

test('a PARAGRAPH SEPARATOR has a short name between double quotes', () => {
  expect(written({ k: 'a\u2029\tb' })).toBe(String.raw`k: "a\P\tb"`);
});

test('a line is broken behind column 80, and the quotes of its key count', () => {
  expect(written({ '#k': `${'x'.repeat(74)} y` })).toBe(`'#k': ${'x'.repeat(74)} y`);
  expect(written({ '#k': `${'x'.repeat(75)} y` })).toBe(`'#k': ${'x'.repeat(75)}\n  y`);
});

test('only the first of several spaces can become a line break', () => {
  expect(written({ k: `${'x'.repeat(74)}\t  y` })).toBe(String.raw`k: "${'x'.repeat(74)}\t  y"`);
  expect(written({ k: `${'x'.repeat(75)}\t  y` })).toBe(
    String.raw`k: "${'x'.repeat(75)}\t` + '\n' + String.raw`  \ y"`,
  );
});

test('a space at the start of a text never becomes a line break, however long the key is', () => {
  const key = 'k'.repeat(100);
  expect(written({ [key]: ' a' })).toBe(`${key}: ' a'`);
  expect(written({ [key]: ' a\t' })).toBe(String.raw`${key}: " a\t"`);
});

test('a text that only ends or begins like a number or a date needs no quotes', () => {
  for (const text of ['a.nan', 'a.inf', '.infx', 'on 2026-01-01']) expect(written({ k: text })).toBe(`k: ${text}`);
});

test('a number with spaces around it is put between double quotes', () => {
  for (const text of ['  5', '5  ', ' .inf']) expect(written({ k: text })).toBe(`k: "${text}"`);
});
