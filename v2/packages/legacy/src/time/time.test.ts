import { expect, test } from 'vitest';
import { phpDateTime, phpHour, phpStrtotime, phpTime } from './time.ts';

// What PHP answers is in the cases of `panel check legacy`.

test('a part of a second is cut off, also before 1970', () => {
  expect(phpTime(new Date('2026-03-01T01:30:00.999Z'))).toBe(1772328600);
  expect(phpTime(new Date(-1))).toBe(-1);
  expect(phpDateTime(new Date('2026-03-01T01:29:59.999Z'), 'Asia/Shanghai')).toBe('2026-03-01 09:29:59');
  expect(phpHour(new Date('2026-03-01T01:29:59.999Z'), 'Asia/Shanghai')).toBe('09');
});

// PHP 8.4.29 gave these answers
test('the year 0 has no sign, and the one before it has', () => {
  expect(phpDateTime(new Date(-62167219200 * 1000), 'UTC')).toBe('0000-01-01 00:00:00');
  expect(phpDateTime(new Date(-62167219201 * 1000), 'UTC')).toBe('-0001-12-31 23:59:59');
});

test('a time in a day that a zone has skipped is the same time of the next day', () => {
  // Samoa went from UTC-10 to UTC+14
  expect(phpStrtotime('2011-12-29 23:59:59', 'Pacific/Apia')).toBe(1325239199);
  expect(phpStrtotime('2011-12-30 06:00:00', 'Pacific/Apia')).toBe(1325260800);
  expect(phpStrtotime('2011-12-30 10:00:00', 'Pacific/Apia')).toBe(1325275200);
  expect(phpStrtotime('2011-12-31 00:00:00', 'Pacific/Apia')).toBe(1325239200);
});

test('a text that no DATETIME column gives is refused, not guessed', () => {
  for (const text of [
    'tomorrow',
    '2026-03-01',
    '2026-03-01 24:00:00',
    '2026-13-01 00:00:00',
    '2026-03-01T09:30:00Z',
    '2026-03-01 09:30:00.5',
    'on 2026-03-01 09:30:00',
  ]) {
    expect(() => phpStrtotime(text, 'Asia/Shanghai')).toThrow('DATETIME');
  }
});
