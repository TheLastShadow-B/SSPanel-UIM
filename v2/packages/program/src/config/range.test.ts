import { expect, test } from 'vitest';
import { isRange } from './range.ts';

test('a range is an address with or without a length, and never everything', () => {
  for (const text of [
    '192.0.2.1',
    '192.0.2.0/24',
    '10.0.0.0/8',
    '2001:db8::/32',
    '::1',
    // the longest and the shortest
    '192.0.2.1/32',
    '10.0.0.0/1',
    '2001:db8::1/128',
    '8000::/1',
  ]) {
    expect(isRange(text), text).toBe(true);
  }
  for (const text of [
    '',
    'example.com',
    '192.0.2.0/33',
    '192.0.2.0/',
    '192.0.2.0/24/1',
    '0.0.0.0/0',
    '::/0',
    '192.0.2.0/x',
    '2001:db8::/129',
    // what JavaScript would take for a number
    '192.0.2.0/ 24',
    '192.0.2.0/24 ',
    '192.0.2.0/+24',
    '192.0.2.0/1e1',
    '192.0.2.0/0x8',
    '192.0.2.0/0008',
  ]) {
    expect(isRange(text), text).toBe(false);
  }
});
