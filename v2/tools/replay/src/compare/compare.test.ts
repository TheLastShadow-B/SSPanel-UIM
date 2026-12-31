import type { Answer, Change } from '@panel/recorder';
import { expect, test } from 'vitest';
import { compareAnswers } from './answer.ts';
import { compareRows } from './rows.ts';

const answer = (body: string | Buffer, headers: Record<string, string> = {}, status = 200): Answer => ({
  status,
  headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
  body: Buffer.from(body),
});
const lines = (old: Answer, now: Answer): readonly (readonly string[])[] =>
  compareAnswers(old, now).map((one) => one.lines);
const rows = (old: readonly Change[], now: readonly Change[]): readonly (readonly string[])[] =>
  compareRows(old, now).map((one) => one.lines);

test('the status comes first, then the headers, then the body', () => {
  const [old, now] = [answer('{"a":1}', { A: '1', B: '2' }), answer('{"a":2}', { B: '3', a: '1' }, 404)];
  expect(lines(old, now)).toEqual([
    ['status: the old panel 200, the new one 404'],
    ['header A: the new panel spells it a'],
    ['header B', 'old panel   "2"', 'new panel   "3"'],
    ['body at a (byte 6)', 'same until  {"a":', 'old panel   1}', 'new panel   2}'],
  ]);
  expect(lines(old, old)).toEqual([]);
});

test('two headers with one name count, in their order', () => {
  const twice = (...values: string[]): Answer => ({
    ...answer(''),
    headers: values.map((value) => ({ name: 'A', value })),
  });
  expect(lines(twice('1', '2'), twice('2', '1'))[0]?.[0]).toBe('header A, number 1');
  expect(lines(twice('1', '2'), twice('1'))[0]).toEqual(['header A, number 2', 'old panel   "2"', 'new panel   NULL']);
});

test('a text that is not JSON is told by its line, and what cannot be seen is written out', () => {
  expect(lines(answer('a: 1\nname: 香港\n'), answer('a: 1\nname: 香消\u200b\n'))).toEqual([
    [
      'body in line 2 (byte 15; 18 bytes, and now 21)',
      'same until  a: 1\\nname: 香',
      'old panel   港\\n',
      'new panel   消\\u200b\\n',
    ],
  ]);
  expect(lines(answer(''), answer('x'))).toEqual([
    ['body (byte 1; 0 bytes, and now 1)', 'old panel   (ends here)', 'new panel   x'],
  ]);
});

test('JSON that means the same and is written in another way is different', () => {
  expect(lines(answer('{"a":[1.0,"\\u6e2f"]}'), answer('{"a":[1.0,"港"]}'))[0]?.[0]).toBe(
    'body at a[1] (byte 12; 20 bytes, and now 17)',
  );
});

const change = (id: string, before?: Change['before'], after?: Change['after'], table = 'user'): Change => ({
  table,
  key: { id },
  ...(before && { before }),
  ...(after && { after }),
});

test('rows: what only one of them did, and values by their column', () => {
  const old = [change('1', { u: '1', d: '1' }, { u: '2', d: null }), change('2', undefined, { id: '2', name: '' })];
  expect(rows(old, old)).toEqual([]);
  expect(
    rows(old, [change('1', { u: '1', t: '5' }, { u: '3', t: '6' }), change('9', undefined, { id: '9' }, 'node')]),
  ).toEqual([
    ['row user id=1, column u', 'old panel   "2"', 'new panel   "3"'],
    ['row user id=1, column d: the new panel left it as it was', 'old panel   NULL'],
    ['row user id=1, column t: the old panel left it as it was', 'new panel   "6"'],
    ['row user id=2: the old panel added it, the new one did not', 'old panel   id "2", name ""'],
    ['row node id=9: the new panel added it, the old one did not', 'new panel   id "9"'],
  ]);
  expect(rows([change('1', { u: '1' }, { u: '2' })], [change('1', { u: '1' })])).toEqual([
    ['row user id=1: the old panel changed it, the new one removed it'],
  ]);
  expect(rows([change('1', { u: '1' })], [change('1', { u: '1' })])).toEqual([]);
});
