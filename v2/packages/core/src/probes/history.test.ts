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
  // one round is enough when it stands for that long
  expect(cellOf([round(before, 'green', { seconds: 720 })])).toMatchObject({ state: 'ok', coveragePercent: 80 });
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
  expect(last('green', round(quarter, 'red'))).toBe('down');
});

test('a round that ends with a quarter of an hour does not count in the next one', () => {
  const { cells } = historyOf(minutes(quarter - 900, 15), quarter + 60, 'green');
  expect(cells[94]).toEqual({ state: 'ok', success: 150, attempts: 150, coveragePercent: 100 });
  expect(cells[95]).toEqual({ state: 'ok', success: 0, attempts: 0, coveragePercent: 0 });
});

test('a day without a round is unknown from end to end', () => {
  const { cells, availabilityPercent, coveragePercent } = historyOf([], quarter + 300, 'gray');
  const unknown = { state: 'unknown', success: 0, attempts: 0, coveragePercent: 0 };
  expect(cells).toEqual(Array<typeof unknown>(96).fill(unknown));
  expect([availabilityPercent, coveragePercent]).toEqual([undefined, 0]);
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

test('a round of which one connection worked is one in which it was available', () => {
  const rounds = [round(quarter, 'yellow', { success: 1 })];
  expect(historyOf(rounds, quarter + 30, 'yellow').availabilityPercent).toBe(100);
});

test('the last cell is measured against the minutes that have begun in it, and is never covered for more than 100 %', () => {
  const coverage = (now: number, count: number) =>
    historyOf(minutes(quarter, count), now, 'green').cells[95]?.coveragePercent;
  expect(coverage(quarter, 0)).toBe(0);
  expect(coverage(quarter + 30, 1)).toBe(100);
  // the second round has just come, and its minute counts already
  expect(coverage(quarter + 60, 2)).toBe(100);
});

test('the share of the day that was measured, which is never more than 100 %', () => {
  const coverage = (now: number, count: number) => {
    const at = (index: number) => historyStart(now) + index * 900;
    const rounds = Array.from({ length: count }, (_, index) => round(at(index), 'green', { seconds: 900 }));
    return historyOf(rounds, now, 'green').coveragePercent;
  };
  expect(coverage(quarter + 899, 48)).toBe(50);
  expect(coverage(quarter + 840, 96)).toBe(100);
});

test('rounds that say the same are one trouble until something else comes', () => {
  const rounds = [
    ...minutes(quarter, 3, 'red'),
    ...minutes(quarter + 180, 2, 'yellow'),
    ...minutes(quarter + 300, 1),
    ...minutes(quarter + 360, 1, 'yellow'),
    // nothing was measured for three minutes
    ...minutes(quarter + 600, 2, 'yellow'),
  ];
  const pieces = [
    { state: 'down', from: quarter, to: quarter + 180, isEndKnown: true },
    { state: 'slow', from: quarter + 180, to: quarter + 300, isEndKnown: true },
    { state: 'slow', from: quarter + 360, to: quarter + 360, isEndKnown: false },
  ];
  const now = quarter + 680;
  const last = { state: 'slow', from: quarter + 600, isEndKnown: false };
  expect(troublesOf(rounds, now, true)).toEqual([...pieces, { ...last, to: undefined }]);
  // nobody knows how it is now
  expect(troublesOf(rounds, now, false)).toEqual([...pieces, { ...last, to: quarter + 660 }]);
});

/** What is known of a carrier that was down for three rounds, and then of whatever came after that. */
const afterThree = (after: readonly TimedReading[], seconds = 60) => {
  const three = [0, 1, 2].map((index) => round(quarter + index * seconds, 'red', { seconds }));
  return troublesOf([...three, ...after], quarter + 7200, false).map(({ from, to, isEndKnown }) => [
    from - quarter,
    (to ?? NaN) - quarter,
    isEndKnown,
  ]);
};

test('a round that says something else ends a trouble, if it comes before the third one after the last is missing', () => {
  const ends = (after: number, status: ProbeColour = 'green') => afterThree([round(quarter + 120 + after, status)]);
  expect(ends(60)).toEqual([[0, 180, true]]);
  // the stamp of a round is some seconds after its minute has begun
  expect(ends(119)).toEqual([[0, 180, true]]);
  // it was measured, and is only not confirmed yet
  expect(ends(60, 'gray')).toEqual([[0, 180, true]]);
  // one was lost, and then two: it ended by the time of the one that came
  expect(ends(120)).toEqual([[0, 240, true]]);
  expect(ends(180)).toEqual([[0, 300, true]]);
  // a second later it is too late, as it is for the newest round
  expect(ends(181)).toEqual([[0, 120, false]]);
  expect(afterThree([])).toEqual([[0, 120, false]]);
});

test('a round that says the same carries a trouble on in that time, and begins another one after it', () => {
  const again = (after: number) =>
    afterThree([round(quarter + 120 + after, 'red'), round(quarter + 180 + after, 'green')]);
  expect(again(60)).toEqual([[0, 240, true]]);
  expect(again(180)).toEqual([[0, 360, true]]);
  expect(again(181)).toEqual([
    [0, 120, false],
    [300, 360, true],
  ]);
});

test('slow is something else than down, also when a round was lost between them', () => {
  const two = [round(quarter, 'red'), round(quarter + 120, 'yellow')];
  expect(troublesOf(two, quarter + 150, true)).toEqual([
    { state: 'down', from: quarter, to: quarter + 120, isEndKnown: true },
    { state: 'slow', from: quarter + 120, to: undefined, isEndKnown: false },
  ]);
});

test('a round without a word about this carrier neither ends a trouble nor makes the time longer', () => {
  const silent = (after: number): TimedReading => ({ measuredAt: quarter + 120 + after, reading: undefined });
  const nothing = (after: number) => round(quarter + 120 + after, 'gray', { success: 0, attempts: 0 });
  const last = quarter + 120;
  for (const between of [silent, nothing]) {
    expect(afterThree([between(60)])).toEqual([[0, 120, false]]);
    expect(afterThree([between(60), round(last + 120, 'green')])).toEqual([[0, 240, true]]);
    expect(afterThree([between(60), round(last + 120, 'red'), round(last + 180, 'green')])).toEqual([[0, 300, true]]);
    expect(afterThree([between(60), between(120), round(last + 181, 'green')])).toEqual([[0, 120, false]]);
  }
});

test('in a group with more targets a round speaks for longer', () => {
  const ends = (after: number) => afterThree([round(quarter + 600 + after, 'green', { seconds: 300 })], 300);
  // early, after a change of the settings
  expect(ends(120)).toEqual([[0, 720, true]]);
  expect(ends(300)).toEqual([[0, 900, true]]);
  expect(ends(900)).toEqual([[0, 1500, true]]);
  expect(ends(901)).toEqual([[0, 600, false]]);
  // it goes by what was usual when the round was made, not by the one that comes after it
  expect(afterThree([round(quarter + 600 + 900, 'green')], 300)).toEqual([[0, 1500, true]]);
  expect(afterThree([round(quarter + 120 + 181, 'green', { seconds: 300 })])).toEqual([[0, 120, false]]);
});

test('what was not measured is not in the shares, also when a trouble goes on over it', () => {
  const rounds = [round(quarter, 'red'), round(quarter + 180, 'red')];
  expect(troublesOf(rounds, quarter + 239, true)).toHaveLength(1);
  expect(historyOf(rounds, quarter + 239, 'red').cells[95]).toEqual({
    ...{ state: 'down', success: 0, attempts: 20 },
    coveragePercent: 50,
  });
});

test('a round that is stamped a little ahead of the clock counts as the others do', () => {
  const two = [round(quarter, 'green'), round(quarter + 70, 'red')];
  const { cells, availabilityPercent } = historyOf(two, quarter + 50, 'red');
  expect(cells[95]).toEqual({ state: 'down', success: 10, attempts: 20, coveragePercent: 100 });
  expect(availabilityPercent).toBe(50);
  expect(troublesOf(two, quarter + 50, true)).toEqual([
    { state: 'down', from: quarter + 60, to: undefined, isEndKnown: false },
  ]);
});

test('the newest round counts for its whole minute, even if that has not begun here', () => {
  const last = (now: number, ...rounds: readonly TimedReading[]) => historyOf(rounds, now, 'green').cells[95];
  // one of the two minutes up to this round
  expect(last(quarter + 50, round(quarter + 70, 'green'))).toMatchObject({ attempts: 10, coveragePercent: 50 });
  // the first and the third of three
  const two = [round(quarter, 'green'), round(quarter + 130, 'green')];
  expect(last(quarter + 110, ...two)).toMatchObject({ attempts: 20, coveragePercent: 67 });
});

test('a minute of the next quarter of an hour is not measured time of this day', () => {
  const rounds = [...minutes(quarter - 120, 2), round(quarter + 10, 'green')];
  // 2 of 1,440 minutes; 3 would be 0.2 %
  expect(historyOf(rounds, quarter - 10, 'green').coveragePercent).toBe(0.1);
});

test('one that belongs to the next quarter of an hour has no cell yet, and a trouble goes on with it', () => {
  const two = [round(quarter - 50, 'red'), round(quarter + 10, 'red')];
  const now = quarter - 10;
  const { cells, availabilityPercent } = historyOf(two, now, 'red');
  expect(cells[95]).toEqual({ state: 'down', success: 0, attempts: 10, coveragePercent: 7 });
  expect(availabilityPercent).toBe(0);
  expect(troublesOf(two, now, true)).toEqual([{ state: 'down', from: quarter - 60, to: undefined, isEndKnown: false }]);
});

test('with a round without a word about this carrier a trouble neither goes on nor ends at a time that is known', () => {
  const rounds = [round(quarter, 'red', { seconds: 300 }), { measuredAt: quarter + 60, reading: undefined }];
  expect(troublesOf(rounds, quarter + 90, true)).toEqual([
    { state: 'down', from: quarter, to: quarter, isEndKnown: false },
  ]);
});
