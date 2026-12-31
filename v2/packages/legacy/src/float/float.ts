/** The number in this many digits, as `d.ddde+x`. In the middle between two, the even one is taken; JavaScript takes the larger. */
function rounded(value: number, digits: number): string {
  const text = value.toExponential(digits - 1);
  const [exact = '', power = ''] = value.toExponential(100).split('e');
  // a digit, the point, and the digits behind it
  const first = exact.slice(0, digits + 1);
  const isMiddle = /^50*$/.test(exact.slice(digits + 1));
  return isMiddle && /[02468]$/.test(first) ? `${first}e${power}` : text;
}

/**
 * A float as PHP prints it with serialize_precision = -1: zend_gcvt() in Zend/zend_strtod.c with the
 * fewest digits that name this float and no other, which are the digits JavaScript prints too. Where
 * the digits go is PHP's own rule. json_encode writes the exponent with "e", yaml_emit with "E".
 *
 * `(string)` rounds to 14 digits instead, the setting `precision` of PHP: hand it in as `most`.
 */
export function floatText(value: number, exponent: 'e' | 'E', most?: number): string {
  if (Number.isNaN(value)) return 'NAN';
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  if (!Number.isFinite(value)) return `${sign}INF`;

  const size = Math.abs(value);
  const [mantissa = '', power = ''] = (most === undefined ? size.toExponential() : rounded(size, most)).split('e');
  const digits = mantissa.replace('.', '').replace(/(?<=.)0+$/, '');
  // where the decimal point stands, counted from the first digit
  const point = Number(power) + 1;

  if (point > (most ?? 17) || point < -3) {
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
