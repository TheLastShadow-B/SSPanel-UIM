import { createPrivateKey, createPublicKey } from 'node:crypto';

/** What stands in front of the 32 bytes of a private key for X25519 in PKCS #8. */
const pkcs8 = Buffer.from('302e020100300506032b656e04220420', 'hex');

/**
 * The bytes of a text in base64, with or without `=` at its end. White space in it does not count. Undefined when
 * something else is wrong with it.
 */
function bytesOf(text: string): Buffer | undefined {
  const written = text.replaceAll(/[ \t\r\n]/g, '');
  const [, digits = '', padding = ''] = /^([A-Za-z0-9+/]*)(=*)$/.exec(written) ?? [];
  if (written !== digits + padding || digits.length % 4 === 1) return undefined;
  if (padding !== '' && (padding.length > 2 || written.length % 4 !== 0)) return undefined;
  return Buffer.from(digits, 'base64');
}

/**
 * The public key of a node with REALITY. The node has the private one in its settings and the customers' apps need the
 * public one, so the panel works it out instead of asking the operator for both. It is what `xray x25519` prints.
 * Takes both ways of writing base64. Undefined when the text is no such key.
 *
 * At both ends the signs that PHP's trim() takes off do not count, and no others: with a no-break space there, which
 * comes along when a key is copied from a page, the old panel had no key either.
 */
export function realityPublicKey(privateKey: string): string | undefined {
  const text = privateKey.replace(/^[ \t\n\r\0\v]+/, '').replace(/[ \t\n\r\0\v]+$/, '');
  const bytes = bytesOf(text.replaceAll('-', '+').replaceAll('_', '/'));
  if (bytes?.length !== 32) return undefined;
  const key = createPrivateKey({ key: Buffer.concat([pkcs8, bytes]), format: 'der', type: 'pkcs8' });
  return createPublicKey(key).export({ format: 'jwk' }).x;
}
