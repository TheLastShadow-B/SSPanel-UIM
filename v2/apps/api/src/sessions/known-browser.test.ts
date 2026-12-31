import { expect, test } from 'vitest';
import { knows, readKnownBrowser, remember } from './known-browser.ts';

const key = 'the key of the tests';
const read = (cookie: string) => {
  const browser = readKnownBrowser(cookie);
  if (!browser) throw new Error('it cannot be read');
  return browser;
};

test('a browser is known to the accounts that signed in with it, and to no other', () => {
  const cookie = remember(key, read(remember(key, undefined, '7')), '8');
  const browser = read(cookie);
  expect(['7', '8', '9', '78', ''].map((account) => knows(key, browser, account))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
  expect(knows('another key', browser, '7')).toBe(false);
});

test('a mark cannot be moved to another browser', () => {
  const [mine, theirs] = [read(remember(key, undefined, '7')), read(remember(key, undefined, '8'))];
  expect(knows(key, { number: mine.number, marks: theirs.marks }, '8')).toBe(false);
  expect(knows(key, { number: theirs.number, marks: mine.marks }, '7')).toBe(false);
});

test('it remembers five accounts, and drops the one that signed in longest ago', () => {
  let cookie = remember(key, undefined, '1');
  const { number } = read(cookie);
  for (const account of ['2', '3', '4', '5', '1', '6']) cookie = remember(key, read(cookie), account);
  const browser = read(cookie);
  expect(browser.number).toBe(number);
  expect(browser.marks).toHaveLength(5);
  expect(['1', '2', '3', '4', '5', '6'].filter((account) => !knows(key, browser, account))).toEqual(['2']);
});

test('nothing in it says which account or which person', () => {
  const [one, other] = [
    remember(key, undefined, 'someone@example.com'),
    remember(key, undefined, 'someone@example.com'),
  ];
  expect(one).toMatch(/^[\w-]{22}\.[\w-]{22}$/);
  expect(one).not.toContain('someone');
  // the same account looks different in every browser
  expect(one.split('.').filter((part) => other.includes(part))).toEqual([]);
});

test('what does not have its form is nothing', () => {
  const good = remember(key, undefined, '7');
  const six = `${good}${`.${'A'.repeat(22)}`.repeat(5)}`;
  for (const text of [undefined, '', 'x', good.split('.')[0], `${good}.`, `${good}x`, six, 'A'.repeat(10_000)]) {
    expect(readKnownBrowser(text)).toBeUndefined();
  }
});
