import { createHmac } from 'node:crypto';
import type { newSession } from '@panel/contract';
import { sql, type Unit } from '@panel/db';
import { parse } from 'hono/utils/cookie';
import type { z } from 'zod';
import { canonicalAddress, networkOf, siteOf } from '../../access/address.ts';
import { browserOf } from '../../access/principal.ts';
import { ProblemError } from '../../errors/problem.ts';
import { checkPassword, pretendToCheck } from '../../passwords/password.ts';
import { comeAgain, OutOfLine, type Place, type Sender } from '../../passwords/queue.ts';
import type { Call } from '../../routing/route.ts';
import type { Services } from '../../services.ts';
import { cookiesFor } from '../../sessions/cookie.ts';
import { dayOf, knows, readKnownBrowser } from '../../sessions/known-browser.ts';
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
function knownBrowser({ config, clock }: Services, email: string, cookies: Readonly<Record<string, string>>) {
  const browser = readKnownBrowser(cookies[cookiesFor(config.baseUrl).known.name]);
  return browser && knows(config.key, browser, email, dayOf(clock)) ? browser.number : undefined;
}

const tooBusy = new ProblemError('too_busy', { headers: { 'retry-after': String(comeAgain.full) } });

/**
 * Lets a try into the line for a password check, or refuses it at once. Nothing has been counted by then, and neither
 * the database nor Redis has been asked, so refusing costs next to nothing.
 */
function takePlace({ passwordQueue }: Services, trier: Trier, address: string, request: Request): Place {
  // all known browsers of one account together: its owner can make up as many as they like
  const sender: Sender =
    trier.kind === 'known browser'
      ? { name: JSON.stringify(['account', trier.email]), isKnown: true, isShared: false }
      : {
          name: JSON.stringify(['network', trier.network]),
          isKnown: false,
          isShared: trier.isNode,
          // a node is one of ours, and has nothing to do with what its neighbours do
          site: trier.isNode ? undefined : siteOf(address),
        };
  const place = passwordQueue.enter(sender, () => request.signal);
  if (place === 'under way') throw underWay;
  if (place === 'full') throw tooBusy;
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

  const browser = knownBrowser(services, email, cookies);
  const trier: Trier =
    browser === undefined
      ? { kind: 'anybody', email, network: networkOf(address), isNode: await services.nodeAddresses.has(address) }
      : { kind: 'known browser', email, browser };
  const place = takePlace(services, trier, address, request);
  let outcome: Outcome = 'neither';
  try {
    const finish = await startTry(services, trier);
    try {
      const { account, isRight } = await place.check(() => checkCredentials(call, db, email));
      if (account && isRight) {
        outcome = 'success';
        if (await needsSecondStep(db, account.id)) throw new ProblemError('second_step_required');
        // nobody would hold this session
        if (request.signal.aborted) throw tooBusy;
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
  } catch (error) {
    // its place in the line went to a better one, or nobody waits for the answer any more
    throw error instanceof OutOfLine ? tooBusy : error;
  } finally {
    place.leave(outcome === 'failure' ? 'wrong password' : 'anything else');
  }
}
