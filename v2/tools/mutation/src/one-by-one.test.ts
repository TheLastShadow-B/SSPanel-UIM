import { expect, test } from 'vitest';
import { switchOn } from './one-by-one.ts';

test('the change is switched on in the file itself, because not every program hands on its environment', () => {
  expect(switchOn('if (g.process.env.__STRYKER_ACTIVE_MUTANT__) {}', '12')).toBe('if ("12") {}');
});

test('a file without the switch is refused, because every change in it would seem to be unnoticed', () => {
  expect(() => switchOn('let a;', '12')).toThrow('has no switch');
});
