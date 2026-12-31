import { createHmac } from 'node:crypto';
import type { newSession } from '@panel/contract';
import { sql, type Unit } from '@panel/db';
import { parse } from 'hono/utils/cookie';
import type { z } from 'zod';
import { canonicalAddress, networkOf } from '../../access/address.ts';
import { belongsToNode } from '../../access/node-address.ts';
import { browserOf } from '../../access/principal.ts';
import { ProblemError } from '../../errors/problem.ts';
import { checkPassword, pretendToCheck } from '../../passwords/password.ts';
import type { Place } from '../../passwords/queue.ts';
import type { Call } from '../../routing/route.ts';
import type { Services } from '../../services.ts';
import { cookiesFor } from '../../sessions/cookie.ts';
import { knows, readKnownBrowser } from '../../sessions/known-browser.ts';
import { noteSignIn, plainEmail, secondsOf, startSession, type Started } from '../../sessions/session.ts';
import { startTry, underWay, type Outcome, type Trier } from './limits.ts';

/** The account with this email address. The database also takes é for e, so it only makes the choice small. */
async function findAccount(db: Unit, email: string) {
  const found = await db.selectFrom('user').select(['id', 'email', 'pass']).where('email', '=', email).execute();
  return found.find((one) => plainEmail(one.email) === email);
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

type SignInCall = Call<undefined, undefined, z.output<typeof newSession>, undefined>;

/**
 * The browser that this try comes from, if it has signed in to the account before. Such a browser has limits and a
 * line of its own, wherever it is, so nobody can use up what the owner of an account may do.
 */
function knownBrowser({ config }: Services, email: string, cookies: Readonly<Record<string, string>>) {
  const browser = readKnownBrowser(cookies[cookiesFor(config.baseUrl).known.name]);
  return browser && knows(config.key, browser, email) ? browser.number : undefined;
}

/**
 * Lets a try into the line for a password check, or refuses it at once. Nothing has been counted by then, and neither
 * the database nor Redis has been asked, so refusing costs next to nothing.
 */
function takePlace({ passwordQueue }: Services, email: string, network: string, browser: string | undefined): Place {
  const sender = browser === undefined ? ['network', network] : ['browser', browser, email];
  const place = passwordQueue.enter(JSON.stringify(sender), browser !== undefined);
  if (place === 'under way') throw underWay();
  if (place === 'full') throw new ProblemError('too_busy', { headers: { 'retry-after': '3' } });
  return place;
}

/** Finds the account and checks the password. An account that does not exist takes as long as one that does. */
async function checkCredentials({ services, log, body }: SignInCall, db: Unit, email: string) {
  const { passwords, key } = services.config;
  const [account, others] = [await findAccount(db, email), await anyPasswords(db, key, email)];
  const result = account ? await checkPassword(body.password, account.pass, passwords.salt) : 'unreadable';
  if (result === 'unreadable') {
    if (account) log.error({ account: Number(account.id) }, 'the stored password of this account cannot be read');
    await pretendToCheck(body.password, others, passwords);
  }
  return { account, isRight: result === 'right' };
}

/** Signs somebody in with an email address and a password, or throws the reason why not. */
export async function signIn(call: SignInCall): Promise<Started> {
  const { services, request, body } = call;
  const { clock, database } = services;
  const email = plainEmail(body.email);
  const address = canonicalAddress(call.address);
  const cookies = parse(request.headers.get('cookie') ?? '');
  const db = database.unit({ newest: true });

  const network = networkOf(address);
  const browser = knownBrowser(services, email, cookies);
  const place = takePlace(services, email, network, browser);
  try {
    const trier: Trier =
      browser === undefined
        ? { kind: 'anybody', email, network, isNode: await belongsToNode(db, address) }
        : { kind: 'known browser', email, browser };
    const finish = await startTry(services, trier);
    let outcome: Outcome = 'neither';
    try {
      const { account, isRight } = await place.check(() => checkCredentials(call, db, email));
      if (account && isRight) {
        outcome = 'success';
        if (await needsSecondStep(db, account.id)) throw new ProblemError('second_step_required');
        const sender = { address, browser: browserOf(request.headers) };
        return await startSession({ ...services, log: call.log }, db, {
          account,
          remember: body.remember,
          sender,
          cookies,
        });
      }
      outcome = 'failure';
      await noteSignIn(db, { account: account?.id, address, succeeded: false, at: secondsOf(clock) });
      throw new ProblemError('wrong_email_or_password', { headers: { 'www-authenticate': 'Bearer' } });
    } finally {
      await finish(outcome);
    }
  } finally {
    place.leave();
  }
}
