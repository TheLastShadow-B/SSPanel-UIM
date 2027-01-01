/** Where the digits of a float go: zend_gcvt() in Zend/zend_strtod.c. `most` is how many digits may stand before the point. */
function placed(negative: boolean, digits: string, point: number, most: number, exponent: 'e' | 'E'): string {
  const sign = negative ? '-' : '';
  if (point > most || point < -3) {
    const shift = point - 1;
    // one digit still gets a fraction: 1.0e+25
    return `${sign}${digits.slice(0, 1)}.${digits.slice(1) || '0'}${exponent}${shift < 0 ? '-' : '+'}${Math.abs(shift)}`;
  }
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  const whole = digits.slice(0, point).padEnd(point, '0');
  const fraction = digits.slice(point);
  // a float without a fraction looks like an int
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

const isNegative = (value: number): boolean => value < 0 || Object.is(value, -0);

function notFinite(value: number): string | undefined {
  if (Number.isNaN(value)) return 'NAN';
  return Number.isFinite(value) ? undefined : `${value < 0 ? '-' : ''}INF`;
}

/**
 * A float as PHP prints it with serialize_precision = -1: with the fewest digits that name this float and no other,
 * which are the digits JavaScript prints too. json_encode writes the exponent with "e", yaml_emit with "E".
 */
export function floatText(value: number, exponent: 'e' | 'E'): string {
  const special = notFinite(value);
  if (special !== undefined) return special;
  const [mantissa = '', power = ''] = Math.abs(value).toExponential().split('e');
  // where the decimal point stands, counted from the first digit
  return placed(isNegative(value), mantissa.replace('.', ''), Number(power) + 1, 17, exponent);
}

/** The digits that PHP gives a float when it becomes a text: precision = 14, which is also what PHP has without a php.ini. */
const precision = 14;

const withoutZeros = (digits: string): string => digits.replace(/(?<=.)0+$/, '');

/**
 * (string) $float, which is also what PHP sends to the database: rounded to 14 digits, so 123456789012346.0 is
 * "1.2345678901235E+14". Exactly between two, the even last digit is taken, as zend_dtoa() does it; JavaScript's own
 * rounding takes the larger one.
 */
export function shortFloatText(value: number): string {
  const special = notFinite(value);
  if (special !== undefined) return special;
  const size = Math.abs(value);
  // what is exactly between two has a 5 as its next digit; everything else is rounded the same way everywhere
  if (!size.toExponential(precision).includes('5e')) {
    const [mantissa = '', power = ''] = size.toExponential(precision - 1).split('e');
    return placed(isNegative(value), withoutZeros(mantissa.replace('.', '')), Number(power) + 1, precision, 'E');
  }
  // more digits than any float needs to show on which side of the middle it is
  const [mantissa = '', power = ''] = size.toExponential(100).split('e');
  const digits = mantissa.replace('.', '');
  const kept = BigInt(digits.slice(0, precision));
  const rest = digits.slice(precision);
  const middle = '5'.padEnd(rest.length, '0');
  const isUp = rest > middle || (rest === middle && kept % 2n === 1n);
  const rounded = String(isUp ? kept + 1n : kept);
  // 9.99… became 10
  const point = Number(power) + 1 + Math.max(0, rounded.length - precision);
  // zend_dtoa() has a way of its own for whole numbers of up to 15 digits, and there it leaves zeros at the end
  const keepsZeros = rest === middle && !isUp && point <= precision + 1 && Number.isInteger(value);
  const shown = keepsZeros ? rounded : withoutZeros(rounded);
  return placed(isNegative(value), shown, point, precision, 'E');
}
