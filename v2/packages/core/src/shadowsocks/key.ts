import { createHash } from 'node:crypto';

/** How many characters of the hash each method takes. */
const lengths: ReadonlyMap<string, number> = new Map([
  ['2022-blake3-aes-128-gcm', 16],
  ['2022-blake3-aes-256-gcm', 32],
  ['2022-blake3-chacha8-poly1305', 32],
  ['2022-blake3-chacha12-poly1305', 32],
  ['2022-blake3-chacha20-poly1305', 32],
]);

/**
 * The key of a customer on a node with Shadowsocks 2022, which wants a key of a fixed length instead of any password.
 * The node and the customer's app have to get the same one. Undefined when the method is none of this kind.
 */
export function shadowsocks2022Key(passwd: string, method: string): string | undefined {
  const length = lengths.get(method);
  if (length === undefined) return undefined;
  return Buffer.from(createHash('sha3-256').update(passwd).digest('hex').slice(0, length)).toString('base64');
}
