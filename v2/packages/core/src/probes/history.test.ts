import { expect, test } from 'vitest';
import { historyOf, historyStart, troublesOf, type TimedReading } from './history.ts';
import type { ProbeColour } from './probe-status.ts';

// `panel check nodes-api` compares whole days with what PHP made of them. Here is what each rule means.

/** A quarter of an hour begins then. */
const quarter = 2_000_000 * 900;
const round = (
  measuredAt: number,
  status: ProbeColour,
  { success = status === 'red' ? 0 : 10, attempts = 10, seconds = 60 } = {},
): TimedReading => ({ measuredAt, reading: { status, success, attempts, seconds } });
const minutes = (from: number, count: number, status: ProbeColour = 'green'): TimedReading[] =>
  Array.from({ length: count }, (_, index) => round(from + index * 60, status));

test('the day begins with a quarter of an hour, so that the last of the 96 cells is the one we are in', () => {
  expect(historyStart(quarter)).toBe(quarter - 95 * 900);
  expect(historyStart(quarter + 899)).toBe(quarter - 95 * 900);
  expect(historyStart(quarter + 900)).toBe(quarter - 94 * 900);
  expect(historyOf([], quarter, 'gray').cells).toHaveLength(96);
});

test('a cell is good when four fifths of it were measured and good', () => {
  const cellOf = (rounds: readonly TimedReading[]) => historyOf(rounds, quarter + 60, 'gray').cells[94];
  const before = quarter - 900;
  expect(cellOf(minutes(before, 12))).toEqual({ state: 'ok', success: 120, attempts: 120, coveragePercent: 80 });
  expect(cellOf(minutes(before, 11))).toMatchObject({ state: 'unknown', coveragePercent: 73 });
  expect(cellOf([...minutes(before, 14), round(before + 840, 'gray')])).toMatchObject({ state: 'unknown' });
});

test('a cell is not good yet with a little less than four fifths', () => {
  const before = quarter - 900;
  // 11 minutes and 54 seconds are 79.3 % of a quarter of an hour
  const rounds = [...minutes(before, 11), round(before + 660, 'green', { seconds: 54 })];
  expect(historyOf(rounds, quarter + 60, 'gray').cells[94]).toMatchObject({ state: 'unknown', coveragePercent: 79 });
});

test('the worst that was confirmed in a cell counts, however little of it was measured', () => {
  const cellOf = (...rounds: readonly TimedReading[]) => historyOf(rounds, quarter + 60, 'gray').cells[94]?.state;
  const before = quarter - 900;
  expect(cellOf(round(before, 'yellow'))).toBe('slow');
  expect(cellOf(round(before, 'red'), round(before + 60, 'yellow'))).toBe('down');
});

test('the last cell shows how it is now, unless something worse was confirmed in it', () => {
  const last = (now: ProbeColour, ...rounds: readonly TimedReading[]) =>
    historyOf(rounds, quarter + 300, now).cells[95]?.state;
  expect(last('green')).toBe('ok');
  expect(last('gray', round(quarter, 'green'))).toBe('unknown');
  expect(last('green', round(quarter, 'yellow'))).toBe('slow');
});

test('a long round counts in both cells that it reaches into, and ends where the next one begins', () => {
  const rounds = [round(quarter - 60, 'green', { seconds: 180 }), round(quarter + 60, 'green', { seconds: 180 })];
  const { cells } = historyOf(rounds, quarter + 300, 'green');
  expect(cells[94]).toMatchObject({ attempts: 10, coveragePercent: 7 });
  expect(cells[95]).toMatchObject({ attempts: 20, coveragePercent: 80 });
});

test('the shares of the whole day', () => {
  const history = historyOf([...minutes(quarter - 180, 2), round(quarter - 60, 'red')], quarter, 'red');
  expect(history.availabilityPercent).toBe(66.67);
  expect(history.coveragePercent).toBe(0.2);
  const nothing = historyOf([round(quarter - 60, 'gray', { success: 0, attempts: 0 })], quarter, 'gray');
  expect([nothing.availabilityPercent, nothing.coveragePercent]).toEqual([undefined, 0]);
});

test('rounds that say the same are one trouble until something else comes', () => {
  const rounds = [
    ...minutes(quarter, 3, 'red'),
    ...minutes(quarter + 180, 2, 'yellow'),
    ...minutes(quarter + 300, 1),
    ...minutes(quarter + 360, 1, 'yellow'),
    // nothing was measured for two minutes
    ...minutes(quarter + 540, 2, 'yellow'),
  ];
  const pieces = [
    { state: 'down', from: quarter, to: quarter + 180 },
    { state: 'slow', from: quarter + 180, to: quarter + 300 },
    { state: 'slow', from: quarter + 360, to: quarter + 420 },
  ];
  const now = quarter + 620;
  expect(troublesOf(rounds, now, true)).toEqual([...pieces, { state: 'slow', from: quarter + 540, to: undefined }]);
  // nobody knows how it is now
  expect(troublesOf(rounds, now, false).at(-1)).toEqual({ state: 'slow', from: quarter + 540, to: quarter + 660 });
});

test('a round that is stamped a little ahead of the clock counts as the others do', () => {
  const two = [round(quarter, 'green'), round(quarter + 70, 'red')];
  const { cells, availabilityPercent } = historyOf(two, quarter + 50, 'red');
  expect(cells[95]).toEqual({ state: 'down', success: 10, attempts: 20, coveragePercent: 100 });
  expect(availabilityPercent).toBe(50);
  expect(troublesOf(two, quarter + 50, true)).toEqual([{ state: 'down', from: quarter + 60, to: undefined }]);
});

test('one that belongs to the next quarter of an hour has no cell yet, and a trouble goes on with it', () => {
  const two = [round(quarter - 50, 'red'), round(quarter + 10, 'red')];
  const now = quarter - 10;
  const { cells, availabilityPercent } = historyOf(two, now, 'red');
  expect(cells[95]).toEqual({ state: 'down', success: 0, attempts: 10, coveragePercent: 7 });
  expect(availabilityPercent).toBe(0);
  expect(troublesOf(two, now, true)).toEqual([{ state: 'down', from: quarter - 60, to: undefined }]);
});

test('a round without a word about this carrier ends the one before, and is no trouble', () => {
  const rounds = [round(quarter, 'red', { seconds: 300 }), { measuredAt: quarter + 60, reading: undefined }];
  expect(troublesOf(rounds, quarter + 90, true)).toEqual([{ state: 'down', from: quarter, to: quarter + 60 }]);
});
