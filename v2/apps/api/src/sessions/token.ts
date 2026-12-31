import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256 random bits. Whoever has it is signed in, so it is in the cookie and nowhere else. */
export const newToken = (): string => randomBytes(32).toString('base64url');

const form = /^[A-Za-z0-9_-]{43}$/;

/**
 * What a token is called in the database and in the code. It leads to the session but is of no use to somebody
 * who reads it. Undefined for a text that cannot be a token.
 */
export const sessionIdOf = (token: string): string | undefined =>
  form.test(token) ? createHash('sha256').update(token).digest('hex') : undefined;

/**
 * Stands for the password and the email address of an account at one moment. A session keeps it, so a change of
 * either ends the session, whoever made it and in whatever way.
 */
export const accountFingerprint = (
  key: string,
  { pass, email }: { readonly pass: string; readonly email: string },
): string =>
  createHmac('sha256', key)
    .update(JSON.stringify(['session of an account', pass, email]))
    .digest('hex');

export const isSame = (one: string, other: string): boolean =>
  one.length === other.length && timingSafeEqual(Buffer.from(one), Buffer.from(other));
