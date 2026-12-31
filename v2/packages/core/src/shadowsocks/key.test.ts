import { expect, test } from 'vitest';
import { shadowsocks2022Key } from './key.ts';

const passwd = 'a password with 中';

// PHP gave these: base64_encode(substr(hash('sha3-256', $passwd), 0, 16)), and 32
test('the key has 16 characters for the short method and 32 for the others', () => {
  expect(shadowsocks2022Key(passwd, '2022-blake3-aes-128-gcm')).toBe('MDgxNDRlOTFlYjliMWJjMQ==');
  for (const method of ['aes-256-gcm', 'chacha8-poly1305', 'chacha12-poly1305', 'chacha20-poly1305']) {
    expect(shadowsocks2022Key(passwd, `2022-blake3-${method}`)).toBe('MDgxNDRlOTFlYjliMWJjMTRmYzRjMjBiOTAxMzlmNDU=');
  }
});

test('a method of another kind has no such key', () => {
  for (const method of ['', 'aes-128-gcm', '2022-BLAKE3-aes-128-gcm', '2022-blake3-aes-128-gcm ']) {
    expect(shadowsocks2022Key(passwd, method)).toBeUndefined();
  }
});
