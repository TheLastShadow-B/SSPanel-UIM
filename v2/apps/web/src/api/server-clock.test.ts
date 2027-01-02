import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createServerClock } from './server-clock.ts';

const minute = 60_000;
const noon = Date.parse('2026-03-01T12:00:00Z');
const header = (time: number): string => new Date(time).toUTCString();

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

/** What the clock says after an answer that the panel wrote at `written`, half of `took` after it was asked for. */
function after(isAheadBy: number, took: number): number {
  const clock = createServerClock();
  const askedAt = Date.now();
  const written = askedAt + took / 2 + isAheadBy;
  vi.advanceTimersByTime(took);
  clock.hear(header(written), askedAt, Date.now());
  return clock.now() - Date.now();
}

it('takes the time of the panel when the computer is wrong, to about a second', () => {
  for (const wrong of [-10 * minute, 10 * minute, 400 * 24 * 60 * minute]) {
    expect(Math.abs(after(wrong, 80) - wrong)).toBeLessThanOrEqual(1080);
  }
});

it('leaves a computer alone that is right, however slow the answer was', () => {
  expect([after(0, 0), after(0, 80), after(0, 9000)]).toEqual([0, 0, 0]);
});

it('stays as it is when the answers only differ in the part of the second', () => {
  const clock = createServerClock();
  const heard = Array.from({ length: 40 }, () => {
    vi.advanceTimersByTime(15_370);
    clock.hear(header(Date.now() + 10 * minute), Date.now(), Date.now());
    return clock.now() - Date.now();
  });
  // each answer can only make it more exact
  expect(heard.slice(20)).toEqual(Array.from({ length: 20 }, () => heard[20]));
  expect(heard.at(-1)).toBeGreaterThan(10 * minute - 1000);
});

it('follows a computer that is put right', () => {
  const clock = createServerClock();
  clock.hear(header(noon + 10 * minute), noon, noon);
  vi.setSystemTime(noon + 10 * minute);
  clock.hear(header(noon + 10 * minute), Date.now(), Date.now());
  expect(Math.abs(clock.now() - Date.now())).toBeLessThanOrEqual(1000);
});

it.each([null, '', 'yesterday'])('goes by the computer when the answer says %j', (date) => {
  const clock = createServerClock();
  clock.hear(date, noon, noon);
  expect(clock.now()).toBe(noon);
});
