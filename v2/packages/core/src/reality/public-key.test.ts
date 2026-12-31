import { expect, test } from 'vitest';
import { realityPublicKey } from './public-key.ts';

// the 32 letters of "a made-up private key of a test!"; PHP's sodium_crypto_scalarmult_base() gave the public key
const key = Buffer.from('a made-up private key of a test!').toString('base64url');
const standard = Buffer.from('a made-up private key of a test!').toString('base64');
const pub = 'L_2s3RsldE6OvFkiqzMzwtdOl0doPMc3-ZFLd3gj0Wc';

test('the public key belongs to the private one, in every way of writing it', () => {
  const broken = `${key.slice(0, 9)} ${key.slice(9)}`;
  for (const text of [key, standard, standard.replace(/=+$/, ''), ` ${key}\n`, `\v\0${key}\0\t\r`, broken]) {
    expect([text, realityPublicKey(text)]).toEqual([text, pub]);
  }
});

test('anything else is no key', () => {
  for (const text of ['', ' ', 'broken', key.slice(4), `${key}AAAA`, `${key}==`, `=${key}`, `${key}*`, '=', '香港']) {
    expect([text, realityPublicKey(text)]).toEqual([text, undefined]);
  }
});

test('PHP takes only some signs off the ends, and none out of the middle', () => {
  const [start, end] = [key.slice(0, 9), key.slice(9)];
  for (const text of [`\u00a0${key}`, `${key}\u2003`, `\f${key}`, `${key}\f`, `${start}\0${end}`, `${start}\v${end}`]) {
    expect([text, realityPublicKey(text)]).toEqual([text, undefined]);
  }
});
