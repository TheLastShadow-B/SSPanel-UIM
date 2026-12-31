import { randomBytes } from 'node:crypto';
import type { Clock } from '@panel/core';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * An identifier for one request, as a ULID: the time in 10 characters, then 16 random ones, so that
 * identifiers sort by time. It is always made here; one that a client sends could carry anything into the log.
 */
export function newRequestId(clock: Clock): string {
  let time = clock.now().getTime();
  let id = '';
  for (let i = 0; i < 10; i++) {
    id = alphabet.charAt(time % 32) + id;
    time = Math.floor(time / 32);
  }
  for (const byte of randomBytes(16)) id += alphabet.charAt(byte % 32);
  return id;
}
