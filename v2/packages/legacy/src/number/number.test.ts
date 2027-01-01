import { describe, expect, test } from 'vitest';
import { PhpFloat, phpFloat, phpMap, type PhpValue } from '../value/value.ts';
import {
  fromWholeColumn,
  inWholeColumn,
  isTrue,
  numberText,
  phpProduct,
  phpSum,
  toPhpFloat,
  toPhpInt,
  toPhpNumber,
  type PhpNumber,
} from './number.ts';

const shown = (value: PhpNumber): string =>
  value instanceof PhpFloat ? `float ${value.value}` : `int ${value.toString()}`;

// PHP 8.4.29 gave these answers: $text * 1, (int) $text, (float) $text, and whether it is true
describe('a text as a number', () => {
  test.each<[string, string | undefined, string, number, boolean]>([
    ['', undefined, '0', 0, false],
    ['5', 'int 5', '5', 5, true],
    [' 5', 'int 5', '5', 5, true],
    ['5 ', 'int 5', '5', 5, true],
    ['+5', 'int 5', '5', 5, true],
    ['-5', 'int -5', '-5', -5, true],
    ['5.', 'float 5', '5', 5, true],
    ['.5', 'float 0.5', '0', 0.5, true],
    ['.55', 'float 0.55', '0', 0.55, true],
    ['1.5', 'float 1.5', '1', 1.5, true],
    ['\v5', 'int 5', '5', 5, true],
    ['5.0', 'float 5', '5', 5, true],
    ['5e2', 'float 500', '500', 500, true],
    ['5e+2', 'float 500', '500', 500, true],
    ['5e-2', 'float 0.05', '0', 0.05, true],
    ['5e', 'int 5', '5', 5, true],
    ['5abc', 'int 5', '5', 5, true],
    ['abc', undefined, '0', 0, true],
    ['abc5', undefined, '0', 0, true],
    ['0x1A', 'int 0', '0', 0, true],
    ['1_000', 'int 1', '1', 1, true],
    ['9223372036854775807', 'int 9223372036854775807', '9223372036854775807', 2 ** 63, true],
    ['9223372036854775808', 'float 9223372036854776000', '9223372036854775807', 2 ** 63, true],
    ['-9223372036854775808', 'int -9223372036854775808', '-9223372036854775808', -(2 ** 63), true],
    ['-9223372036854775809', 'float -9223372036854776000', '-9223372036854775808', -(2 ** 63), true],
    ['9007199254740993', 'int 9007199254740993', '9007199254740993', 9007199254740992, true],
    ['1e1000', 'float Infinity', '0', Number.POSITIVE_INFINITY, true],
    ['\0', undefined, '0', 0, true],
    ['0', 'int 0', '0', 0, false],
    ['0.0', 'float 0', '0', 0, true],
    [' ', undefined, '0', 0, true],
  ])('%j', (text, number, int, float, truth) => {
    for (const value of [text, Uint8Array.from(Buffer.from(text))]) {
      if (number === undefined) expect(() => toPhpNumber(value)).toThrow(TypeError);
      else expect(shown(toPhpNumber(value))).toBe(number);
      expect(String(toPhpInt(value))).toBe(int);
      expect(toPhpFloat(value)).toBe(float);
      expect(isTrue(value)).toBe(truth);
    }
  });
});

// (int) $float of the same PHP
test.each([
  [1e20, 7766279631452241920n],
  [2 ** 64, 0n],
  [2 ** 63, -9223372036854775808n],
  [-1e20, -7766279631452241920n],
  [1.9, 1n],
  [-1.9, -1n],
  [1e-5, 0n],
  [1e300, 0n],
  [Number.POSITIVE_INFINITY, 0n],
  [Number.NaN, 0n],
])('the float %d is the int %d', (value, int) => {
  expect(toPhpInt(phpFloat(value))).toBe(int);
});

test('what is no text', () => {
  const table: [PhpValue, string | undefined, bigint, boolean][] = [
    [null, 'int 0', 0n, false],
    [false, 'int 0', 0n, false],
    [true, 'int 1', 1n, true],
    [[], undefined, 0n, false],
    [[0], undefined, 1n, true],
    // not the text "5", of which this would be the byte
    [[53], undefined, 1n, true],
    [7, 'int 7', 7n, true],
    [2n ** 60n, 'int 1152921504606846976', 2n ** 60n, true],
    [phpFloat(2), 'float 2', 2n, true],
    // an object, even without anything in it
    [phpMap(), undefined, 1n, true],
  ];
  for (const [value, number, int, truth] of table) {
    if (number === undefined) expect(() => toPhpNumber(value)).toThrow(TypeError);
    else expect(shown(toPhpNumber(value))).toBe(number);
    expect(toPhpInt(value)).toBe(int);
    expect(toPhpFloat(value)).toBe(Number(int));
    expect(isTrue(value)).toBe(truth);
  }
});

test('ints stay exact until they no longer fit, and a float makes a float of both', () => {
  expect(shown(phpSum(9007199254740993n, 2))).toBe('int 9007199254740995');
  expect(shown(phpSum(9223372036854775807n, 1))).toBe('float 9223372036854776000');
  expect(shown(phpSum(9007199254740993n, phpFloat(0)))).toBe('float 9007199254740992');
  expect(shown(phpSum(1, phpFloat(0.5)))).toBe('float 1.5');
  expect(shown(phpProduct(3037000499n, 3037000499n))).toBe('int 9223372030926249001');
  expect(shown(phpProduct(3037000500n, 3037000500n))).toBe('float 9223372037000250000');
  expect(shown(phpProduct(10, phpFloat(0.1)))).toBe('float 1');
});

describe('a column for whole numbers from 0', () => {
  // MariaDB 11.8.10 wrote these into a BIGINT UNSIGNED for the text of the number
  test.each<[PhpNumber, bigint]>([
    [18, 18n],
    [9007199254740993n, 9007199254740993n],
    [phpFloat(1.4), 1n],
    [phpFloat(1.5), 2n],
    [phpFloat(2.5), 3n],
    [phpFloat(-0.4), 0n],
    [phpFloat(-0), 0n],
    [phpFloat(1e-7), 0n],
    [phpFloat(1234570037607123), 1234570037607100n],
    [phpFloat(2 ** 63), 9223372036854800000n],
  ])('takes %o', (value, stored) => {
    expect(inWholeColumn(value)).toBe(stored);
  });

  test.each<PhpNumber>([
    -1,
    phpFloat(-0.5),
    phpFloat(1.9e19),
    phpFloat(Number.POSITIVE_INFINITY),
    phpFloat(Number.NaN),
  ])('refuses %o', (value) => {
    expect(() => inWholeColumn(value)).toThrow(RangeError);
  });

  test('comes back as an int, or as a float where an int is too small', () => {
    expect(shown(fromWholeColumn(2n ** 63n - 1n))).toBe('int 9223372036854775807');
    expect(shown(fromWholeColumn(2n ** 63n))).toBe('float 9223372036854776000');
  });
});

test('an int is written in full, a float with 14 digits', () => {
  expect(numberText(1234567890123456789n)).toBe('1234567890123456789');
  expect(numberText(phpFloat(Number(1234567890123456789n)))).toBe('1.2345678901235E+18');
});
