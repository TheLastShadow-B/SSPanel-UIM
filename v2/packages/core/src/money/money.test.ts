import { describe, expect, test } from 'vitest';
import { Money } from './money.ts';

describe('reading and writing', () => {
  test.each([
    ['0', '0.00'],
    ['12', '12.00'],
    ['12.3', '12.30'],
    ['0.05', '0.05'],
    ['-0.05', '-0.05'],
    ['-0.00', '0.00'],
    ['9999999999.99', '9999999999.99'],
    ['90071992547409.93', '90071992547409.93'],
  ])('%s is written as %s', (text, written) => {
    expect(Money.parse(text).toString()).toBe(written);
  });

  test.each(['', ' 1', '1 ', '+1', '1.', '.5', '1.234', '1,00', '1e3', 'NaN', '0x10', '١'])('refuses "%s"', (text) => {
    expect(() => Money.parse(text)).toThrow(RangeError);
  });

  test('goes in and out as a whole number of the smallest unit', () => {
    expect(Money.ofMinor(-1234n).toString()).toBe('-12.34');
    expect(Money.parse('-12.34').minor).toBe(-1234n);
  });

  test('is a decimal string in JSON', () => {
    expect(JSON.stringify({ price: Money.parse('19.9') })).toBe('{"price":"19.90"}');
  });
});

describe('arithmetic', () => {
  test('adding a tenth ten times gives exactly one', () => {
    let sum = Money.zero;
    for (let i = 0; i < 10; i++) sum = sum.plus(Money.parse('0.10'));
    expect(sum.compare(Money.parse('1'))).toBe(0);
  });

  test('subtraction can go below zero', () => {
    expect(Money.parse('1').minus(Money.parse('2.5')).toString()).toBe('-1.50');
  });

  test('compares by value', () => {
    const sorted = ['2', '-1', '10'].map((text) => Money.parse(text)).sort((a, b) => a.compare(b));
    expect(sorted.map(String)).toEqual(['-1.00', '2.00', '10.00']);
  });

  test.each([
    ['10.01', 50n, 100n, 'half-up', '5.01'],
    ['10.01', 50n, 100n, 'down', '5.00'],
    ['-10.01', 50n, 100n, 'half-up', '-5.01'],
    ['-10.01', 50n, 100n, 'down', '-5.00'],
    ['10.00', 1n, 3n, 'half-up', '3.33'],
    ['20.00', 1n, 3n, 'half-up', '6.67'],
    ['10.00', 0n, 3n, 'half-up', '0.00'],
  ] as const)('%s × %s/%s, %s, is %s', (amount, numerator, denominator, rounding, result) => {
    expect(Money.parse(amount).share(numerator, denominator, rounding).toString()).toBe(result);
  });

  test.each([0n, -3n])('refuses the denominator %s, because it is not positive', (denominator) => {
    expect(() => Money.parse('1').share(1n, denominator, 'down')).toThrow('the denominator must be positive');
  });
});
