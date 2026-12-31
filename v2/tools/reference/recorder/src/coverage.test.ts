import { expect, test } from 'vitest';
import { judge, readCoverage, readRanges, writeCoverage, writeRanges, type Coverage } from './coverage.ts';

const known = new Set([3, 4, 7, 9, 12]);
const coverage: Coverage = {
  commit: 'a'.repeat(40),
  seed: 1,
  lines: new Map([
    ['src/A.php', known],
    ['src/B.php', new Set<number>()],
  ]),
  ran: new Map([
    ['reads', new Map([['src/A.php', new Set([3, 4, 7])]])],
    ['writes', new Map([['src/A.php', new Set([12])]])],
  ]),
};

test('a range goes over lines that cannot run, and not over one that did not', () => {
  expect(writeRanges(new Set([3, 4, 7, 12]), known)).toBe('3-7,12');
  expect(readRanges('3-7,12', known)).toEqual(new Set([3, 4, 7, 12]));
  expect(() => readRanges('5-6', known)).toThrow('no line that can run');
});

test('what is written is read again', () => {
  const text = writeCoverage(coverage);
  expect(readCoverage(text)).toEqual(coverage);
  expect(writeCoverage(readCoverage(text))).toBe(text);
  // a line that did not run, added to those that ran
  expect(() => readCoverage(text.replace('ran writes 12', 'ran writes 9-12'))).toThrow(
    'not how the recorder writes it',
  );
});

test('the first file may belong to a group that comes later', () => {
  const lines = new Map([
    ['src/A.php', known],
    ['src/C.php', known],
  ]);
  const ran = new Map([
    ['reads', new Map([['src/C.php', new Set([3])]])],
    ['writes', new Map([...lines])],
  ]);
  expect(readCoverage(writeCoverage({ ...coverage, lines, ran })).ran.size).toBe(2);
});

test('a line that did not run needs a reason, and a line that ran must not have one', () => {
  const [bare] = judge(coverage, '# nothing\n');
  expect(bare).toMatchObject({ total: 5, covered: 4, excused: 0, missing: new Set([9]), stale: new Set() });
  const [excused] = judge(coverage, 'src/A.php:9 cannot happen\n');
  expect(excused).toMatchObject({ covered: 4, excused: 1, missing: new Set(), stale: new Set() });
  const [stale] = judge(coverage, 'src/A.php:7-9 cannot happen\n');
  expect(stale).toMatchObject({ missing: new Set(), stale: new Set([7]) });
  expect(() => judge(coverage, 'src/C.php:7 other\n')).toThrow('is not in coverage.txt');
  expect(() => judge(coverage, 'src/A.php:9\n')).toThrow('and why');
});
