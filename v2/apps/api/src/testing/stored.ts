import { randomBytes } from 'node:crypto';
import { hash } from '@node-rs/bcrypt';

const usual = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const ofBcrypt = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * A password as PHP stores it with bcrypt. Each round more doubles the work: PHP 8.4 takes 12, and 4, the least there
 * is, keeps tests quick.
 */
export function storedPassword(password: string, rounds = 4): Promise<string> {
  const salt = randomBytes(16).toString('base64').slice(0, 22);
  const letters = salt.replaceAll(/./g, (letter) => ofBcrypt.charAt(usual.indexOf(letter)));
  return hash(password, { salt: `$2y$${String(rounds).padStart(2, '0')}$${letters}` });
}
