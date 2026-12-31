import { expect, test } from 'vitest';
import { readsSystemTime } from './scan.ts';

test.each([
  'const now = Date.now();',
  'const now = new Date();',
  'const now = new Date;',
  'const now = Date();',
  'const { now } = Date;',
  "const now = Date['now']();",
  'const Time = Date; Time.now();',
  'const now = new Date(...[]);',
  'const now = globalThis.Date.now();',
  'clock({ time: Date });',
  'const start = performance.now();',
  'const start = globalThis.performance.now();',
  "import { performance as p } from 'node:perf_hooks';",
  'const start = process.hrtime.bigint();',
  'const now = Temporal.Now.instant();',
])('finds: %s', (code) => {
  expect(readsSystemTime('example.ts', code).length).toBeGreaterThan(0);
});

test.each([
  'const start = new Date(0);',
  "const start = new Date('2026-01-01T00:00:00Z');",
  'const time = Date.UTC(2026, 0, 1);',
  "const time = Date.parse('2026-01-01');",
  'const isDate = value instanceof Date;',
  'function later(time: Date): Date { return new Date(time.getTime() + 1); }',
  'const dates: Date[] = []; const byDay = new Map<string, Date>();',
  'interface Row { Date: string } const row = { Date: "x" }; row.Date;',
  'const now = clock.now();',
  '// Date.now() in a comment\nconst text = "Date.now()";',
])('accepts: %s', (code) => {
  expect(readsSystemTime('example.ts', code)).toEqual([]);
});

test('names the line', () => {
  expect(readsSystemTime('example.ts', 'const a = 1;\nconst b = Date.now();')[0]?.line).toBe(2);
});
