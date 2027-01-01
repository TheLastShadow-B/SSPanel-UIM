import { expect, test } from 'vitest';
import { isUsableRate, rateAt, type DynamicRate } from './dynamic-rate.ts';

const rate = (
  curve: DynamicRate['curve'],
  highest: number,
  highestAt: number,
  lowest: number,
  lowestAt: number,
): DynamicRate => ({ curve, highest, highestAt, lowest, lowestAt });
const day = (of: DynamicRate): number[] => Array.from({ length: 24 }, (_, hour) => rateAt(of, hour));

// DynamicRate::getRateByTime() of the old panel gave these for the 24 hours
test.each<[string, DynamicRate, readonly number[]]>([
  [
    'a curve',
    rate('logistic', 2.5, 22, 0.5, 4),
    [
      2.07, 1.5, 0.93, 0.64, 0.5, 0.51, 0.51, 0.53, 0.56, 0.61, 0.72, 0.9, 1.16, 1.5, 1.84, 2.1, 2.28, 2.39, 2.44, 2.47,
      2.49, 2.49, 2.5, 2.36,
    ],
  ],
  [
    'a line',
    rate('linear', 2.5, 22, 0.5, 4),
    [
      1.83, 1.5, 1.17, 0.83, 0.5, 0.61, 0.72, 0.83, 0.94, 1.06, 1.17, 1.28, 1.39, 1.5, 1.61, 1.72, 1.83, 1.94, 2.06,
      2.17, 2.28, 2.39, 2.5, 2.17,
    ],
  ],
  [
    'a curve from midnight to midnight',
    rate('logistic', 3, 24, 1, 0),
    [
      1, 1, 1, 1, 1.01, 1.01, 1.03, 1.06, 1.11, 1.22, 1.4, 1.66, 2, 2.34, 2.6, 2.78, 2.89, 2.94, 2.97, 2.99, 2.99, 3, 3,
      3,
    ],
  ],
  [
    'a line with the largest rate',
    rate('linear', 999, 23, 0.01, 1),
    [
      499.5, 0.01, 45.42, 90.83, 136.24, 181.64, 227.05, 272.46, 317.87, 363.28, 408.69, 454.1, 499.51, 544.91, 590.32,
      635.73, 681.14, 726.55, 771.96, 817.37, 862.77, 908.18, 953.59, 999,
    ],
  ],
  [
    // at midnight the curve is at its lowest and the line at its highest
    'a curve that is highest at the end of the day',
    rate('logistic', 2.5, 24, 0.5, 4),
    [
      0.5, 2.07, 1.5, 0.93, 0.5, 0.5, 0.51, 0.51, 0.53, 0.56, 0.61, 0.72, 0.9, 1.16, 1.5, 1.84, 2.1, 2.28, 2.39, 2.44,
      2.47, 2.49, 2.49, 2.5,
    ],
  ],
  [
    'a line that is highest at the end of the day',
    rate('linear', 2.5, 24, 0.5, 4),
    [2.5, 2, 1.5, 1, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.4],
  ],
  [
    'the highest and the lowest rate are not rounded, and what lies between is',
    rate('linear', 2.125, 20, 0.125, 4),
    [
      1.13, 0.88, 0.63, 0.38, 0.125, 0.25, 0.38, 0.5, 0.63, 0.75, 0.88, 1, 1.13, 1.25, 1.38, 1.5, 1.63, 1.75, 1.88, 2,
      2.125, 1.88, 1.63, 1.38,
    ],
  ],
  ['a rate that stays the same is not rounded', rate('logistic', 1.005, 20, 1.005, 4), Array<number>(24).fill(1.005)],
  ['both at the same hour', rate('linear', 1.7, 14, 0, 14), Array<number>(24).fill(1.7)],
])('%s', (_, of, rates) => {
  expect(day(of)).toEqual(rates);
  expect(isUsableRate(of)).toBe(true);
});

test.each<[string, DynamicRate]>([
  ['a rate below zero', rate('linear', 2, 20, -0.1, 4)],
  ['a rate that is too large', rate('linear', 999.01, 20, 1, 4)],
  ['an hour that no day has', rate('linear', 2, 25, 1, 4)],
  ['an hour below zero', rate('linear', 2, 20, 1, -1)],
  ['the lowest after the highest', rate('linear', 2, 4, 1, 20)],
  ['what is no number', rate('linear', Number.NaN, 20, 1, 4)],
])('%s counts as 1', (_, of) => {
  expect(new Set(day(of))).toEqual(new Set([1]));
  expect(isUsableRate(of)).toBe(false);
});
