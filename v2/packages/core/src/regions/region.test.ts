import { expect, test } from 'vitest';
import { regionOf } from './region.ts';

// `panel check nodes-api` compares more than 2,000 names with what PHP says. Here is what the rules mean.
test.each([
  ['香港 01', 'HK'],
  ['HK01', 'HK'],
  ['my tokyo node', 'JP'],
  // not in the middle of a word
  ['BUS 1', undefined],
  ['Trojan', undefined],
  ['Singapore', 'SG'],
  ['', undefined],
  // a flag before a name, a name before a code, and of two names the first
  ['Japan 🇭🇰', 'HK'],
  ['US, London', 'GB'],
  ['London, Tokyo', 'GB'],
  ['Tokyo, London', 'JP'],
  // the longer of two that begin at the same place
  ['印度尼西亚', 'ID'],
  ['印度', 'IN'],
])('%j is in %s', (name, region) => {
  expect(regionOf(name)).toBe(region);
});
