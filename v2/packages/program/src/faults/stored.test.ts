import { expect, test } from 'vitest';
import { readDetail, readSubject } from './stored.ts';

test('what a fault is about is read from its text, and anything else is nothing', () => {
  for (const text of ['node:7', 'watcher:2', 'page:1', 'entry:192.0.2.1', 'entry:2001:db8::1', 'panel']) {
    expect(readSubject(text)).toBe(text);
  }
  for (const text of ['', 'node:', 'node:0', 'node:07', 'node:1e3', 'node:x', 'entry:', 'panel:1', 'somebody:1']) {
    expect(readSubject(text)).toBeUndefined();
  }
});

test('details that are broken are details that nobody knows', () => {
  const whole = { entries: ['192.0.2.1'], watchers: [1, 2], reached: 'name', works: true };
  expect(readDetail(JSON.stringify(whole))).toEqual(whole);
  expect(readDetail('{"silent":false,"alone":true}')).toEqual({ silent: false, alone: true });
  for (const text of ['', 'null', '[]', '{"entries":"x"}', '{"reached":"the moon"}'])
    expect(readDetail(text)).toEqual({});
});
