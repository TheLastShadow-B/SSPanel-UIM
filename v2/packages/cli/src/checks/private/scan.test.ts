import { expect, test } from 'vitest';
import { addresses, scan } from './scan.ts';

// Put together here, because the check reads this file too.
const address = (...parts: number[]): string => parts.join('.');
const kinds = (text: string, aliases: string[] = []): string[] => scan(text, aliases).map(({ kind }) => kind);

test.each([
  address(8, 8, 8, 8),
  address(172, 32, 0, 1),
  address(192, 0, 3, 1),
  address(198, 51, 101, 1),
  address(100, 128, 0, 1),
  address(223, 255, 255, 255),
])('finds the public address %s', (text) => {
  expect(kinds(text)).toEqual(['a public IPv4 address']);
  expect(kinds(`http://${text}:8080/x`)).toHaveLength(1);
  expect(kinds(`The server is ${text}.`)).toHaveLength(1);
});

test.each([
  '192.0.2.1',
  '198.51.100.255',
  '203.0.113.7',
  '10.1.2.3',
  '172.31.255.255',
  '192.168.1.1',
  '127.0.0.1',
  '0.0.0.0',
  '255.255.255.0',
  '1.2.3',
  address(1, 2, 3, 4, 5),
  address(8, 8, 8, 256),
])('accepts %s', (text) => {
  expect(kinds(text)).toEqual([]);
});

test.each(['', 'RSA ', 'OPENSSH ', 'EC ', 'ENCRYPTED '])('finds a private key: "%s"', (type) => {
  expect(kinds(['-----BEGIN ', type, 'PRIVATE', ' KEY-----'].join(''))).toEqual(['a private key']);
  expect(kinds(`-----BEGIN ${type}PUBLIC KEY-----`)).toEqual([]);
});

test('finds the alias as a word of its own, and does not repeat it', () => {
  const found = scan('one\nssh Some-Box uptime\nsome-boxes', ['some-box']);
  expect(found).toEqual([{ line: 2, kind: 'the SSH alias of a real machine' }]);
  expect(kinds('a.b', ['a.b'])).toHaveLength(1);
  expect(kinds('axb', ['a.b'])).toEqual([]);
});

test('an accepted address is accepted exactly as it stands, and nothing near it', () => {
  const accepted = new Set(addresses(`dns: ${address(8, 8, 8, 8)}, range: ${address(9, 9, 9, 0)}/24`));
  const found = (text: string): number => scan(text, [], accepted).length;
  expect(found(`- ${address(8, 8, 8, 8)}`)).toBe(0);
  expect(found(`- ${address(8, 8, 8, 8)}:53`)).toBe(0);
  expect(found(`- ${address(8, 8, 8, 80)}`)).toBe(1);
  expect(found(`- ${address(8, 8, 8, 9)}`)).toBe(1);
  expect(found(`- ${address(8, 8, 8, 8)}/24`)).toBe(1);
  expect(found(`- ${address(9, 9, 9, 0)}/24`)).toBe(0);
  expect(found(`- ${address(9, 9, 9, 0)}`)).toBe(1);
  expect(found(`- ${address(9, 9, 9, 1)}`)).toBe(1);
  expect(found(['-----BEGIN PRIVATE', ' KEY-----'].join(''))).toBe(1);
});
