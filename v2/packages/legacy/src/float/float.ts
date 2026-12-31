/**
 * A float as PHP prints it with serialize_precision = -1: zend_gcvt() in Zend/zend_strtod.c with the
 * fewest digits that name this float and no other, which are the digits JavaScript prints too. Where
 * the digits go is PHP's own rule. json_encode writes the exponent with "e", yaml_emit with "E".
 */
export function floatText(value: number, exponent: 'e' | 'E'): string {
  if (Number.isNaN(value)) return 'NAN';
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  if (!Number.isFinite(value)) return `${sign}INF`;

  const [mantissa = '', power = ''] = Math.abs(value).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  // where the decimal point stands, counted from the first digit
  const point = Number(power) + 1;

  if (point > 17 || point < -3) {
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
