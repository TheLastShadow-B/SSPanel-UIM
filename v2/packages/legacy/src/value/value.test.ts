import { expect, test } from 'vitest';
import { toPhpJson, toPhpYaml } from '../index.ts';
import { PhpEncodeError, phpFloat, phpMap } from './value.ts';

// What PHP prints is in the cases of `panel check legacy`. These are the rules of the values themselves.

test('a number is an int, and one that is no exact whole number is refused', () => {
  expect(toPhpJson({ port: 443, traffic: 2n ** 60n, zero: -0 })).toBe(
    '{"port":443,"traffic":1152921504606846976,"zero":0}',
  );
  expect(() => toPhpJson(1.5)).toThrow('use phpFloat');
  expect(() => toPhpJson(2 ** 53)).toThrow('use phpFloat');
  expect(() => toPhpJson(NaN)).toThrow('use phpFloat');
  expect(() => toPhpJson(2n ** 63n)).toThrow('64 bits');
});

test('a plain object with a key that JavaScript moves is refused, and phpMap keeps its place', () => {
  expect(() => toPhpJson({ b: 1, 7: 2 })).toThrow('use phpMap');
  expect(() => toPhpYaml([{ 0: 'a' }])).toThrow('use phpMap');
  const entries = [
    ['b', 1],
    [7, 2],
  ] as const;
  expect(toPhpJson(phpMap(entries))).toBe('{"b":1,"7":2}');
});

test('an object of a class is refused, because its fields may not be all that it is', () => {
  // @ts-expect-error the compiler refuses it too
  expect(() => toPhpJson({ at: new Date(0) })).toThrow('not a PHP value');
});

test('undefined is refused wherever it stands, and never printed', () => {
  const holes: unknown[] = [1, undefined, 3];
  // eslint has no exception for a hole on purpose, so it is made here: [1, , 3]
  Reflect.deleteProperty(holes, 1);
  for (const encode of [toPhpJson, toPhpYaml]) {
    for (const value of [undefined, { a: undefined }, [undefined], holes]) {
      // @ts-expect-error the compiler refuses it too
      expect(() => encode(value)).toThrow('undefined is not a PHP value; write null or leave the key out');
    }
  }
});

test('a function and a symbol are refused too', () => {
  for (const encode of [toPhpJson, toPhpYaml]) {
    // @ts-expect-error the compiler refuses it too
    expect(() => encode([() => 1])).toThrow('a function is not a PHP value');
    // @ts-expect-error the compiler refuses it too
    expect(() => encode([Symbol('a')])).toThrow('a symbol is not a PHP value');
  }
});

test('phpMap finds, replaces and removes by key as a PHP array does', () => {
  const map = phpMap([
    ['a', 1],
    ['7', 2],
  ]);
  map.set(7, 3).set('b', null).delete('a');
  expect([...map]).toEqual([
    ['7', 3],
    ['b', null],
  ]);
  expect([map.get(7n), map.has('7'), map.has('a'), map.size]).toEqual([3, true, false, 2]);
});

test('half of a surrogate pair is refused, as a value and as a key', () => {
  for (const encode of [toPhpJson, toPhpYaml]) {
    expect(() => encode('\ud83c')).toThrow(PhpEncodeError);
    expect(() => encode({ 'a\udc00': 1 })).toThrow(PhpEncodeError);
  }
});

test('what cannot be encoded says so with its own error', () => {
  expect(() => toPhpJson(phpFloat(Infinity))).toThrow(PhpEncodeError);
  expect(() => toPhpJson(new Uint8Array([0xff]))).toThrow(PhpEncodeError);
});
