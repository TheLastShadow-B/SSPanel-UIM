import { expect, test } from 'vitest';
import { changesOf, type Mutant } from './changes.ts';

const mutant = (id: string, line: number, from: number, to: number, replacement: string): Mutant => ({
  id,
  status: 'Survived',
  replacement,
  start: { line, column: from },
  end: { line, column: to },
  reason: '',
});

test('a change is named by its line and by what stands there before and after', () => {
  expect(changesOf('a.ts', 'let a;\n  if (b < 1) go();\n', [mutant('7', 2, 7, 12, 'b <= 1')])).toEqual([
    {
      id: '7',
      file: 'a.ts',
      line: 2,
      place: 'if (b < 1) go();',
      change: 'b < 1 → b <= 1',
      status: 'Survived',
      reason: '',
    },
  ]);
});

test('a name does not change when lines are added above', () => {
  const name = (source: string, line: number): unknown[] =>
    changesOf('a.ts', source, [mutant('1', line, 1, 2, 'b')]).map(({ place, change }) => [place, change]);
  expect(name('\n\na;', 3)).toEqual(name('a;', 1));
});

test('the same change in two equal lines is two changes, numbered from the top', () => {
  const found = changesOf('a.ts', 'a;\na;\n', [mutant('2', 2, 1, 2, 'b'), mutant('1', 1, 1, 2, 'b')]);
  expect(found.map(({ id, place }) => [id, place])).toEqual([
    ['1', 'a;'],
    ['2', 'a; (no. 2)'],
  ]);
});

test('two rules that lead to the same text are one change', () => {
  expect(changesOf('a.ts', 'a;', [mutant('1', 1, 1, 2, 'b'), mutant('2', 1, 1, 2, 'b')])).toHaveLength(1);
});

test('what goes over several lines is written in one', () => {
  const block: Mutant = { ...mutant('1', 1, 4, 2, '{}'), end: { line: 3, column: 2 } };
  expect(changesOf('a.ts', 'do {\n  go();\n}\n', [block])[0]?.change).toBe('{ go(); } → {}');
});
