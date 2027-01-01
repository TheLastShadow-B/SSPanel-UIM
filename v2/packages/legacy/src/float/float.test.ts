import { expect, test } from 'vitest';
import { shortFloatText } from './float.ts';

// (string) $float of PHP 8.4.29
test.each([
  [0, '0'],
  [-0, '-0'],
  [1, '1'],
  [-1.5, '-1.5'],
  [0.1, '0.1'],
  [1 / 3, '0.33333333333333'],
  [1234567.891, '1234567.891'],
  [12345678901234, '12345678901234'],
  // in the middle between two, the even one is taken
  [12345678901235.5, '12345678901236'],
  [12345678901234.5, '12345678901234'],
  [123456789012345, '1.2345678901234E+14'],
  [123456789012355, '1.2345678901236E+14'],
  // and then a zero at the end stays, unless it came from rounding up or there are more than 15 digits
  [248328884110105, '2.4832888411010E+14'],
  [123456789012395, '1.234567890124E+14'],
  [2483288841101050, '2.483288841101E+15'],
  // just beside the middle it is the nearer one, whether the last digit is even or not
  [1.234567890123452, '1.2345678901235'],
  [1.234567890123348, '1.2345678901233'],
  [1234570037607123, '1.2345700376071E+15'],
  [99999999999999.5, '1.0E+14'],
  [999999999999995, '1.0E+15'],
  [2 ** 63, '9.2233720368548E+18'],
  [1e25, '1.0E+25'],
  [0.0001, '0.0001'],
  [0.00001, '1.0E-5'],
  [1.5e-7, '1.5E-7'],
  [1e300, '1.0E+300'],
  [Number.POSITIVE_INFINITY, 'INF'],
  [Number.NEGATIVE_INFINITY, '-INF'],
  [Number.NaN, 'NAN'],
])('%d is written as %s', (value, text) => {
  expect(shortFloatText(value)).toBe(text);
});
