import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock } from '@panel/core';
import { afterAll, expect, test } from 'vitest';
import { clockRuns, fileClock, readTime, setClock } from './file-clock.ts';

const folder = mkdtempSync(join(tmpdir(), 'panel-clock-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});
const file = join(folder, 'now');
const zone = 'Asia/Shanghai';

test('it stands still where it was put, runs when told to, and a change holds at once', () => {
  const real = fixedClock(new Date('2026-12-31T00:00:00Z'));
  const clock = fileClock(file, real);
  setClock(file, new Date('2026-03-01T01:30:00Z'), { real });
  real.advance(5000);
  expect(clock.now().toISOString()).toBe('2026-03-01T01:30:00.000Z');
  expect(clockRuns(file)).toBe(false);

  for (const start of ['2031-12-31T23:59:58.500Z', '2020-02-29T00:00:00.000Z', real.now().toISOString()]) {
    setClock(file, new Date(start), { running: true, real });
    expect(clockRuns(file)).toBe(true);
    expect(clock.now().toISOString()).toBe(start);
    real.advance(2000);
    expect(clock.now().getTime() - new Date(start).getTime()).toBe(2000);
  }
});

test('a time without an offset is local', () => {
  expect(readTime('2026-03-01T09:30:00', zone).toISOString()).toBe('2026-03-01T01:30:00.000Z');
  expect(readTime('2026-03-01T09:30', zone).toISOString()).toBe('2026-03-01T01:30:00.000Z');
  expect(readTime('2026-03-01T09:30:00Z', zone).toISOString()).toBe('2026-03-01T09:30:00.000Z');
  expect(readTime('2026-03-01T09:30:00-05:00', zone).toISOString()).toBe('2026-03-01T14:30:00.000Z');
});

test('what is not a time is refused', () => {
  for (const text of ['', 'tomorrow', '2026-03-01', '2026-02-30T00:00:00', '2026-03-01T25:00:00Z', '1772328600']) {
    expect(() => readTime(text, zone)).toThrow('not a time');
  }
  // an hour that the change to summer time leaves out
  expect(() => readTime('2026-03-29T02:30:00', 'Europe/Berlin')).toThrow('not a time');
  writeFileSync(file, 'soon');
  expect(() => fileClock(file).now()).toThrow('does not hold a time');
  expect(() => fileClock(join(folder, 'none')).now()).toThrow('cannot be read');
});
