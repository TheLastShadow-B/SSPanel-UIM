import { expect, test } from 'vitest';
import { knows, readKnownBrowser, remember } from './known-browser.ts';

const key = 'the key of the tests';
const today = 20_000;
const read = (cookie: string) => {
  const browser = readKnownBrowser(cookie);
  if (!browser) throw new Error('it cannot be read');
  return browser;
};

test('a browser is known to the accounts that signed in with it, and to no other', () => {
  const cookie = remember(key, read(remember(key, undefined, '7', today)), '8', today);
  const browser = read(cookie);
  expect(['7', '8', '9', '78', ''].map((account) => knows(key, browser, account, today))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
  expect(knows('another key', browser, '7', today)).toBe(false);
});

test('a mark cannot be moved to another browser', () => {
  const [mine, theirs] = [read(remember(key, undefined, '7', today)), read(remember(key, undefined, '8', today))];
  expect(knows(key, { number: mine.number, marks: theirs.marks }, '8', today)).toBe(false);
  expect(knows(key, { number: theirs.number, marks: mine.marks }, '7', today)).toBe(false);
});

test('a mark counts for 180 days, to the end of the last one, and its day cannot be changed', () => {
  const browser = read(remember(key, undefined, '7', today));
  expect([0, 1, 180, 181, 5000].map((days) => knows(key, browser, '7', today + days))).toEqual([
    true,
    true,
    true,
    false,
    false,
  ]);
  const later = { ...browser, marks: browser.marks.map((mark) => ({ ...mark, day: mark.day + 100 })) };
  expect(knows(key, later, '7', today + 181)).toBe(false);
  expect(knows(key, later, '7', today)).toBe(false);
});

test('signing in again renews the day of that account alone', () => {
  const two = read(remember(key, read(remember(key, undefined, '7', today)), '8', today));
  const renewed = read(remember(key, two, '7', today + 100));
  expect(renewed.number).toBe(two.number);
  expect(renewed.marks.map(({ day }) => day)).toEqual([today, today + 100]);
  expect(['7', '8'].map((account) => knows(key, renewed, account, today + 200))).toEqual([true, false]);
  // what is over goes when the cookie is written again
  expect(read(remember(key, renewed, '9', today + 200)).marks).toHaveLength(2);
});

test('it remembers five accounts, and drops the one that signed in longest ago', () => {
  let cookie = remember(key, undefined, '1', today);
  const { number } = read(cookie);
  for (const account of ['2', '3', '4', '5', '1', '6']) cookie = remember(key, read(cookie), account, today);
  const browser = read(cookie);
  expect(browser.number).toBe(number);
  expect(browser.marks).toHaveLength(5);
  expect(['1', '2', '3', '4', '5', '6'].filter((account) => !knows(key, browser, account, today))).toEqual(['2']);
});

test('nothing in it says which account or which person', () => {
  const [one, other] = [1, 2].map(() => remember(key, undefined, 'someone@example.com', today));
  expect(one).toMatch(/^[\w-]{22}\.20000\.[\w-]{22}$/);
  expect(one).not.toContain('someone');
  // the same account looks different in every browser
  expect(one?.split('.').filter((part) => other?.includes(part))).toEqual(['20000']);
});

test('what a browser was given before an update of the panel still counts', () => {
  // worked out once without the code of the panel
  const given = 'AbCdEfGhIjKlMnOpQrStUv.20000.jk49e-HHQ0vFdY_M8wgYPA';
  expect(knows('the key of the tests', read(given), 'someone@example.com', today)).toBe(true);
  expect(knows('the key of the tests', read(given), 'somebody@example.com', today)).toBe(false);
});

test('what does not have its form is nothing', () => {
  const good = remember(key, undefined, '7', today);
  const [number = '', day = '', mark = ''] = good.split('.');
  const six = `${good}${`.${day}.${'A'.repeat(22)}`.repeat(5)}`;
  for (const text of [undefined, '', 'x', number, `${number}.${mark}`, `${number}.${day}`, `${number}.-1.${mark}`]) {
    expect(readKnownBrowser(text)).toBeUndefined();
  }
  for (const text of [`${number}.1e3.${mark}`, `${good}.`, `${good}x`, six, 'A'.repeat(10_000)]) {
    expect(readKnownBrowser(text)).toBeUndefined();
  }
});
