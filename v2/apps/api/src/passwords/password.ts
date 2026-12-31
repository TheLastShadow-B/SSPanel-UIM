import { argon2, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { verify } from '@node-rs/bcrypt';
import type { Config } from '../config/config.ts';

type Method = Config['passwords']['method'];

/** What the text in `user.pass` turned out to be. */
type Stored =
  | { readonly kind: 'bcrypt'; readonly start: string; readonly hash: string }
  | {
      readonly kind: 'argon2i' | 'argon2id';
      readonly start: string;
      readonly memory: number;
      readonly passes: number;
      readonly parallelism: number;
      readonly nonce: Buffer;
      readonly digest: Buffer;
    }
  | { readonly kind: 'sha'; readonly digest: Buffer };

/** More work than PHP ever asks for is a sign of damage, and doing it would stop the server. */
const highest = { rounds: 16, memory: 256 * 1024, passes: 16, parallelism: 16 };

const bcryptForm = /^(\$2[aby]\$(\d\d)\$)[./A-Za-z0-9]{53}$/;
const argon2Form =
  /^(\$(argon2id?)\$v=19\$m=(\d{1,7}),t=(\d{1,3}),p=(\d{1,3})\$)([A-Za-z0-9+/]{11,86})\$([A-Za-z0-9+/]{22,86})$/;
const shaForm = /^[0-9a-f]{64}$/;

/** Reads a stored hash. The text alone decides of which kind it is. Undefined: damaged, or of an unknown kind. */
function read(stored: string): Stored | undefined {
  // SHA-256 and SHA3-256 look the same, so both are tried
  if (shaForm.test(stored)) return { kind: 'sha', digest: Buffer.from(stored, 'hex') };
  const [, bcryptStart = '', rounds] = bcryptForm.exec(stored) ?? [];
  if (rounds !== undefined) {
    const fits = Number(rounds) >= 4 && Number(rounds) <= highest.rounds;
    return fits ? { kind: 'bcrypt', start: bcryptStart, hash: stored } : undefined;
  }
  const [, start = '', variant, m, t, p, nonce = '', digest = ''] = argon2Form.exec(stored) ?? [];
  if (variant === undefined) return undefined;
  const [memory, passes, parallelism] = [Number(m), Number(t), Number(p)];
  const fits =
    passes >= 1 &&
    passes <= highest.passes &&
    parallelism >= 1 &&
    parallelism <= highest.parallelism &&
    memory >= 8 * parallelism &&
    memory <= highest.memory;
  if (!fits) return undefined;
  return {
    kind: variant === 'argon2i' ? 'argon2i' : 'argon2id',
    start,
    memory,
    passes,
    parallelism,
    nonce: Buffer.from(nonce, 'base64'),
    digest: Buffer.from(digest, 'base64'),
  };
}

const deriveArgon2 = promisify(argon2);

/** bcrypt in PHP ends a password at its first NUL. (That it looks at 72 bytes at most is a part of bcrypt itself.) */
function untilNul(password: Buffer): Buffer {
  const end = password.indexOf(0);
  return end === -1 ? password : password.subarray(0, end);
}

async function matches(password: string, stored: Stored, salt: string): Promise<boolean> {
  const bytes = Buffer.from(password, 'utf8');
  switch (stored.kind) {
    case 'bcrypt':
      return verify(untilNul(bytes), stored.hash);
    case 'argon2i':
    case 'argon2id': {
      const { kind, memory, passes, parallelism, nonce, digest } = stored;
      const parameters = { message: bytes, nonce, memory, passes, parallelism, tagLength: digest.length };
      return timingSafeEqual(await deriveArgon2(kind, parameters), digest);
    }
    case 'sha': {
      const [sha2, sha3] = ['sha256', 'sha3-256'].map((name) =>
        timingSafeEqual(createHash(name).update(bytes).update(salt, 'utf8').digest(), stored.digest),
      );
      return sha2 === true || sha3 === true;
    }
  }
}

/** Whether this is the password that `stored` was made from. 'unreadable': no password can be. */
export async function checkPassword(
  password: string,
  stored: string,
  salt: string,
): Promise<'right' | 'wrong' | 'unreadable'> {
  const known = read(stored);
  if (!known) return 'unreadable';
  return (await matches(password, known, salt)) ? 'right' : 'wrong';
}

/** The start of a hash as PHP 8.4 writes it when nothing else is said. */
const usual: Readonly<Record<Method, string>> = {
  bcrypt: '$2y$12$',
  argon2i: '$argon2i$v=19$m=65536,t=4,p=1$',
  argon2id: '$argon2id$v=19$m=65536,t=4,p=1$',
  sha256: '',
  sha3: '',
};

/**
 * Takes as long as checking a password against the first of `likes` that can be read, and finds nothing out. For an
 * account that does not exist, or whose hash cannot be read: the time of the answer would otherwise tell. Without
 * any to be like, the configured kind is taken.
 */
export async function pretendToCheck(
  password: string,
  likes: readonly string[],
  { method, salt }: Config['passwords'],
): Promise<void> {
  const known = likes.map(read).find((one) => one !== undefined);
  const start = known ? ('start' in known ? known.start : '') : usual[method];
  const rest = start.startsWith('$argon2')
    ? `${'A'.repeat(22)}$${'A'.repeat(43)}`
    : start === ''
      ? '0'.repeat(64)
      : '.'.repeat(53);
  await checkPassword(password, start + rest, salt);
}
