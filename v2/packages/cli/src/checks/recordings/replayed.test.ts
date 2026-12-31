import { ChoiceError, newPanel } from '@panel/replay';
import { expect, test } from 'vitest';
import { readArguments, replayed } from './replayed.ts';

test('names, and which server is meant', () => {
  expect(readArguments(['mod_mu-read'])).toEqual({ names: ['mod_mu-read'] });
  expect(readArguments(['a', 'b', '--test-server'])).toEqual({ names: ['a', 'b'], fault: '' });
  expect(readArguments(['--test-server=status', 'a'])).toEqual({ names: ['a'], fault: 'status' });
});

test.each([
  [['--test-server'], 'name a group'],
  [['a', '--fast'], 'unknown option --fast'],
  [['a', '--test-server='], 'unknown option --test-server='],
  [['a', '--test-server', '--fast'], 'unknown option --test-server --fast'],
])('%j is refused', (args, message) => {
  expect(() => readArguments(args)).toThrow(message);
});

test('a name that no recording begins with is refused before anything is started', async () => {
  await expect(replayed(['nothing-like-this'], newPanel())).rejects.toThrow(ChoiceError);
});
