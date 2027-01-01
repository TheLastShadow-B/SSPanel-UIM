import { canaries } from '@panel/dataset';
import { expect, test } from 'vitest';
import { parseJson } from '../../lib/json.ts';
import { brokenText } from './own-rows.ts';

test('a log that repeats why a round cannot be read holds a text that the check looks for', () => {
  expect(() => parseJson(brokenText)).toThrow(brokenText);
  expect(canaries.some(({ text }) => brokenText.includes(text))).toBe(true);
});
