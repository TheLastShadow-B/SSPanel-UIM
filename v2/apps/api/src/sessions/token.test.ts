import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { accountFingerprint, isSame, newToken, sessionIdOf } from './token.ts';

test('a token is called by its SHA-256, and a text that only contains one has no name', () => {
  const token = newToken();
  expect(sessionIdOf(token)).toBe(createHash('sha256').update(token).digest('hex'));
  for (const text of [`x${token}`, `${token}x`, ` ${token}`, `${token}\n`, token.slice(1), `${token.slice(1)}=`, '']) {
    expect([text, sessionIdOf(text)]).toEqual([text, undefined]);
  }
});

test('texts of different lengths are not the same, and that is no error', () => {
  expect(isSame('abc', 'abc')).toBe(true);
  for (const other of ['abd', 'ab', 'abcd', '']) expect([other, isSame('abc', other)]).toEqual([other, false]);
});

test('the fingerprint of an account is the same after an update of the panel, so that no session ends by it', () => {
  // worked out once without the code of the panel
  const pass = 'a stored password';
  const email = 'someone@example.com';
  const sample = '1dd97082ba0a752fccfa31b9977b933dabe5e41ac3555397720104e76b43e094';
  expect(accountFingerprint('the key of the tests', { pass, email })).toBe(sample);
  // and none of the three can be exchanged
  const others = [
    accountFingerprint('another key', { pass, email }),
    accountFingerprint('the key of the tests', { pass: email, email: pass }),
    accountFingerprint('the key of the tests', { pass: `${pass}x`, email }),
    accountFingerprint('the key of the tests', { pass, email: `${email}x` }),
  ];
  expect(new Set([sample, ...others]).size).toBe(5);
});
