import { describe, expect, it } from 'vitest';
import { componentsZh } from '../wording/shared.zh.ts';
import { fullTime, lengthText, spanText, whenText } from './time.ts';

it('writes a time of the API in the zone of the panel, whatever zone the browser is in', () => {
  expect(fullTime('2026-03-01T00:29:40+08:00')).toBe('2026-03-01 00:29:40');
  expect(fullTime('2026-02-28T12:59:59.250-09:30')).toBe('2026-02-28 12:59:59');
  expect(fullTime('2026-02-28T12:59:59Z')).toBe('2026-02-28 12:59:59');
});

/** Shortly after midnight where the panel is. It is the day before in Europe, and in the browser of these tests. */
const night = Date.parse('2026-03-01T00:10:00+08:00');

describe('a moment as briefly as it is clear', () => {
  it.each([
    ['2026-03-01T00:05:59+08:00', '00:05'],
    ['2026-02-28T23:55:00+08:00', '昨天 23:55'],
    ['2026-02-28T00:00:00+08:00', '昨天 00:00'],
    ['2026-02-27T23:59:59+08:00', '2 月 27 日 23:59'],
    ['2025-12-31T23:00:00+08:00', '2025 年 12 月 31 日 23:00'],
    // in the same minute, where another panel is: the day there has not ended
    ['2026-02-28T06:40:00-09:30', '06:40'],
    ['2026-02-28T16:05:00Z', '16:05'],
    ['soon', 'soon'],
  ])('writes %s as %s', (time, text) => {
    expect(whenText(time, night, componentsZh)).toBe(text);
  });

  it('calls it yesterday as soon as the day of the panel has changed', () => {
    const time = '2026-02-28T23:55:00+08:00';
    expect(whenText(time, Date.parse('2026-02-28T23:59:59+08:00'), componentsZh)).toBe('23:55');
    expect(whenText(time, Date.parse('2026-03-01T00:00:00+08:00'), componentsZh)).toBe('昨天 23:55');
  });
});

describe('from when to when', () => {
  it.each([
    ['2026-03-01T00:01:00+08:00', '2026-03-01T00:06:00+08:00', '00:01 至 00:06'],
    ['2026-02-28T03:10:00+08:00', '2026-02-28T04:40:00+08:00', '昨天 03:10 至 04:40'],
    ['2026-02-28T23:50:00+08:00', '2026-03-01T00:05:00+08:00', '昨天 23:50 至今天 00:05'],
    ['2026-02-27T23:50:00+08:00', '2026-02-28T00:05:00+08:00', '2 月 27 日 23:50 至昨天 00:05'],
  ])('names the day of the end when it is another one: %s, %s', (from, to, text) => {
    expect(spanText(from, to, night, componentsZh)).toBe(text);
  });
});

describe('how long it took', () => {
  const minute = 60_000;
  it.each([
    [-minute, '不到 1 分钟'],
    [minute - 1, '不到 1 分钟'],
    [minute, '1 分钟'],
    [90 * minute, '90 分钟'],
    [120 * minute, '2 小时'],
    [135 * minute, '2 小时 15 分钟'],
    [48 * 60 * minute - 1, '47 小时 59 分钟'],
    [48 * 60 * minute, '2 天'],
  ])('writes %i milliseconds as %s', (length, text) => {
    expect(lengthText(length, componentsZh)).toBe(text);
  });
});
