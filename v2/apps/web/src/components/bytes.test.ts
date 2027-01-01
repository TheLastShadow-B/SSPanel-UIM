import { expect, it } from 'vitest';
import { amountOf } from './bytes.ts';

const gigabyte = 1024 ** 3;

it.each([
  [0, '0.00 GB'],
  [1, '< 0.01 GB'],
  [gigabyte * 0.0049, '< 0.01 GB'],
  [gigabyte * 0.005, '0.01 GB'],
  [500 * gigabyte, '500.00 GB'],
  [312.345 * gigabyte, '312.35 GB'],
  [1023.99 * gigabyte, '1023.99 GB'],
  // not 1024.00 GB, and not by 1000
  [1024 * gigabyte - 1, '1.00 TB'],
  [1024 * gigabyte, '1.00 TB'],
  [1536 * gigabyte, '1.50 TB'],
  [2 ** 64, '16777216.00 TB'],
])('writes %d bytes as %s', (bytes, text) => {
  expect(amountOf(bytes)).toBe(text);
});
