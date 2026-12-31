import { createHmac } from 'node:crypto';
import type { newSession } from '@panel/contract';
import { sql, type Unit } from '@panel/db';
import { parse } from 'hono/utils/cookie';
import type { z } from 'zod';
import { canonicalAddress } from '../../access/address.ts';
import { browserOf } from '../../access/principal.ts';
import { ProblemError } from '../../errors/problem.ts';
import { checkPassword, pretendToCheck } from '../../passwords/password.ts';
import type { Call } from '../../routing/route.ts';
import { cookieFor } from '../../sessions/cookie.ts';
import { noteSignIn, secondsOf, startSession, type Started } from '../../sessions/session.ts';
import { countTry } from './limits.ts';

/** Two email addresses are the same when this is. The rest of the comparison is exact. */
const plain = (email: string): string => email.trim().toLowerCase();

/** The account with this email address. The database also takes é for e, so it only makes the choice small. */
async function findAccount(db: Unit, email: string) {
  const found = await db.selectFrom('user').select(['id', 'email', 'pass']).where('email', '=', email).execute();
  return found.find((one) => plain(one.email) === email);
}

/**
 * The stored passwords of a few accounts, always the same ones for the same email address. What it takes to check a
 * password differs from account to account, so an account that does not exist has to be like one that does.
 */
async function anyPasswords(db: Unit, key: string, email: string): Promise<string[]> {
  const digest = createHmac('sha256', key)
    .update(JSON.stringify(['any account', email]))
    .digest();
  const from = sql<string>`(select floor(max(id) * ${digest.readUInt32BE() / 2 ** 32}) from user)`;
  const rows = await db.selectFrom('user').select('pass').where('id', '>=', from).orderBy('id').limit(5).execute();
  return rows.map(({ pass }) => pass);
}

/** Anything but a passkey, which is a way to sign in by itself, is a second step. So is a kind that nobody knows. */
async function needsSecondStep(db: Unit, account: string): Promise<boolean> {
  const devices = await db.selectFrom('mfa_devices').select('type').where('userid', '=', Number(account)).execute();
  return devices.some(({ type }) => type !== 'passkey');
}

/** Signs somebody in with an email address and a password, or throws the reason why not. */
export async function signIn({
  services,
  log,
  request,
  body,
  address: from,
}: Call<undefined, undefined, z.output<typeof newSession>, undefined>): Promise<Started> {
  const { config, clock, database } = services;
  const email = plain(body.email);
  const address = canonicalAddress(from);
  const attempt = await countTry(services, email, address);
  const db = database.unit({ newest: true });
  let known: string | undefined;
  try {
    const [account, others] = [await findAccount(db, email), await anyPasswords(db, config.key, email)];
    known = account?.id;
    const result = account ? await checkPassword(body.password, account.pass, config.passwords.salt) : 'unreadable';
    if (result === 'unreadable') {
      if (account) log.error({ account: Number(account.id) }, 'the stored password of this account cannot be read');
      await pretendToCheck(body.password, others, config.passwords);
    }
    if (account && result === 'right') {
      if (await needsSecondStep(db, account.id)) throw new ProblemError('second_step_required');
      const started = await startSession(services, db, {
        account,
        remember: body.remember,
        sender: { address, browser: browserOf(request.headers) },
        previous: parse(request.headers.get('cookie') ?? '')[cookieFor(config.baseUrl).name],
      });
      await attempt.forgetFailures();
      return started;
    }
  } catch (error) {
    await attempt.takeBack();
    throw error;
  }
  // from here on the try stays counted
  await noteSignIn(db, { account: known, address, succeeded: false, at: secondsOf(clock) });
  throw new ProblemError('wrong_email_or_password', { headers: { 'www-authenticate': 'Bearer' } });
}
