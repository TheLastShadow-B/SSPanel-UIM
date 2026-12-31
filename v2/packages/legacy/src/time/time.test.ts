import { expect, test } from 'vitest';
import { phpDateTime, phpHour, phpStrtotime, phpTime } from './time.ts';

// What PHP answers is in the cases of `panel check legacy`.

test('a part of a second is cut off, also before 1970', () => {
  expect(phpTime(new Date('2026-03-01T01:30:00.999Z'))).toBe(1772328600);
  expect(phpTime(new Date(-1))).toBe(-1);
  expect(phpDateTime(new Date('2026-03-01T01:29:59.999Z'), 'Asia/Shanghai')).toBe('2026-03-01 09:29:59');
  expect(phpHour(new Date('2026-03-01T01:29:59.999Z'), 'Asia/Shanghai')).toBe('09');
});

test('a text that no DATETIME column gives is refused, not guessed', () => {
  for (const text of ['tomorrow', '2026-03-01', '2026-03-01 24:00:00', '2026-13-01 00:00:00', '2026-03-01T09:30:00Z']) {
    expect(() => phpStrtotime(text, 'Asia/Shanghai')).toThrow('DATETIME');
  }
});
