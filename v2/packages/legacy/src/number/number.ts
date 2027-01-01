import { shortFloatText } from '../float/float.ts';
import { phpBool, phpInt } from '../loose/loose.ts';
import { intText, PhpFloat, phpFloat, PhpMap, type PhpValue } from '../value/value.ts';

/** A number of PHP: `number` and `bigint` are an int, as everywhere in this package. */
export type PhpNumber = number | bigint | PhpFloat;

const intMin = -(2n ** 63n);
const intMax = 2n ** 63n - 1n;
const isInt = (value: bigint): boolean => value >= intMin && value <= intMax;

/** The number that a text begins with, as _is_numeric_string_ex() finds it: "7", " 7", "1.5", "1e3" and "7abc". */
const beginning = /^[ \t\n\r\v\f]*([+-]?(?:([0-9]+)(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?)/;

function numberIn(text: string): PhpNumber | undefined {
  const [, number, whole, fraction, exponent] = beginning.exec(text) ?? [];
  if (number === undefined) return undefined;
  if (whole === undefined || fraction !== undefined || exponent !== undefined) return phpFloat(Number(number));
  const value = BigInt(number.replace('+', ''));
  return isInt(value) ? value : phpFloat(Number(number));
}

/** Only the first bytes of a text matter here, and they are ASCII. */
const textIn = (value: string | Uint8Array): string =>
  typeof value === 'string' ? value : Buffer.from(value).toString('latin1');

/**
 * What a value is in a calculation. Nothing is 0, and a text is the number that it begins with. PHP throws for a text
 * that begins with none, for an array and for an object, and so does this.
 */
export function toPhpNumber(value: PhpValue): PhpNumber {
  if (value === null || value === false) return 0;
  if (value === true) return 1;
  if (typeof value === 'number' || typeof value === 'bigint' || value instanceof PhpFloat) return value;
  const number = typeof value === 'string' || value instanceof Uint8Array ? numberIn(textIn(value)) : undefined;
  if (number === undefined) throw new TypeError('PHP does not calculate with this value');
  return number;
}

/** The float that PHP calculates with as soon as the other number is one. */
export const asFloat = (value: PhpNumber): number => (value instanceof PhpFloat ? value.value : Number(value));

/** $a + $b: an int as long as both are ints and the sum has 64 bits, and a float otherwise. */
export function phpSum(a: PhpNumber, b: PhpNumber): PhpNumber {
  if (!(a instanceof PhpFloat) && !(b instanceof PhpFloat)) {
    const sum = BigInt(a) + BigInt(b);
    if (isInt(sum)) return sum;
  }
  return phpFloat(asFloat(a) + asFloat(b));
}

/** $a * $b, by the same rule. */
export function phpProduct(a: PhpNumber, b: PhpNumber): PhpNumber {
  if (!(a instanceof PhpFloat) && !(b instanceof PhpFloat)) {
    const product = BigInt(a) * BigInt(b);
    if (isInt(product)) return product;
  }
  return phpFloat(asFloat(a) * asFloat(b));
}

// phpInt() and phpBool() read a PhpMap as an array, which `{}` is for json_decode($json, true). For json_decode($json) it
// is an object, and an object is 1 and true even when it is empty. That is how these three read it.

/** (int) $value. */
export const toPhpInt = (value: PhpValue): bigint => (value instanceof PhpMap ? 1n : BigInt(phpInt(value)));

/** Whether PHP takes the value for true. */
export const isTrue = (value: PhpValue): boolean => value instanceof PhpMap || phpBool(value);

/** (float) $value. A text that begins with no number is 0. */
export function toPhpFloat(value: PhpValue): number {
  if (typeof value === 'number' || typeof value === 'bigint' || value instanceof PhpFloat) return asFloat(value);
  if (typeof value === 'string' || value instanceof Uint8Array) return Number(beginning.exec(textIn(value))?.[1] ?? 0);
  return isTrue(value) ? 1 : 0;
}

/** (string) $number, which is also what PHP sends to the database for it. */
export const numberText = (value: PhpNumber): string =>
  value instanceof PhpFloat ? shortFloatText(value.value) : intText(value);

const columnMax = 2n ** 64n - 1n;

/**
 * What a column BIGINT UNSIGNED holds after PHP has sent it this number. A float goes there as text with 14 digits, and
 * MariaDB rounds what that says: a half goes up. A number that does not fit is refused, as the database refuses it.
 */
export function inWholeColumn(value: PhpNumber): bigint {
  const number = value instanceof PhpFloat ? value.value : value;
  // 14 digits say all of it: the same as below, and nearly every number is like this
  if (number >= 0 && number < 1e14 && (typeof number === 'bigint' || Number.isInteger(number))) return BigInt(number);
  const [, sign, whole = '', fraction = '', exponent = '0'] =
    /^(-?)([0-9]+)(?:\.([0-9]+))?(?:E([+-][0-9]+))?$/.exec(numberText(value)) ?? [];
  const digits = BigInt(whole + fraction);
  const shift = Number(exponent) - fraction.length;
  const unit = 10n ** BigInt(Math.abs(shift));
  const size = shift >= 0 ? digits * unit : digits / unit + (2n * (digits % unit) >= unit ? 1n : 0n);
  // the text of INF and NAN has no digits
  if (whole === '' || size > columnMax || (sign === '-' && size > 0n)) {
    throw new RangeError('the number does not fit into a column for whole numbers from 0');
  }
  return size;
}

/** The number that PHP reads from such a column. What an int cannot hold comes as text, and is a float in a calculation. */
export const fromWholeColumn = (value: bigint): PhpNumber => (isInt(value) ? value : phpFloat(Number(value)));
