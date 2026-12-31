import type { Clock } from '@panel/core';
import { readSettings, transaction, type Unit } from '@panel/db';
import type { Sender } from '../access/principal.ts';
import type { Config } from '../config/config.ts';
import type { Log } from '../log/log.ts';
import { cookiesFor } from './cookie.ts';
import { dayOf, knownFor, readKnownBrowser, remember as rememberBrowser } from './known-browser.ts';
import { accountFingerprint, newToken, sessionIdOf } from './token.ts';

const hour = 3600;
const day = 24 * hour;

/** The time as the tables of the old panel hold it: whole seconds. */
export const secondsOf = (clock: Clock): number => Math.floor(clock.now().getTime() / 1000);

/** Two email addresses are the same when this is. The rest of the comparison is exact. */
export const plainEmail = (email: string): string => email.trim().toLowerCase();

/** When a session ends that is not remembered: an hour after its last use, and a day after it began at the latest. */
export const endAfter = (lastUse: number, began: number): number => Math.min(lastUse + hour, began + day);

/** Writes down that somebody tried to sign in, as the old panel does, if the operator wants that. */
export async function noteSignIn(
  db: Unit,
  what: {
    /** Undefined: there is no such account. */
    readonly account: string | undefined;
    readonly address: string;
    readonly succeeded: boolean;
    readonly at: number;
  },
): Promise<void> {
  const settings = await readSettings(db, ['login_log']);
  if (!settings.yesOrNo('login_log', false)) return;
  await db
    .insertInto('login_ip')
    .values({ userid: what.account ?? '0', ip: what.address, datetime: what.at, type: what.succeeded ? 0 : 1 })
    .execute();
}

async function rememberedDays(db: Unit, log: Log): Promise<number> {
  const settings = await readSettings(db, ['rememberMeDuration'], {
    onMisfit: ({ setting }) => {
      log.warn({ setting }, 'the value of this setting does not fit, so its default counts');
    },
  });
  return settings.number('rememberMeDuration', 7, { min: 1, max: 3650 });
}

export interface Start {
  /**
   * The account as it was read when the caller made sure who this is. It is not read again here: if its password
   * or email address has changed since, this session must not live.
   */
  readonly account: { readonly id: string; readonly email: string; readonly pass: string };
  readonly remember: boolean;
  readonly sender: Sender;
  /** The cookies that the browser sent. A session that it has already ends. */
  readonly cookies: Readonly<Record<string, string>>;
}

export interface Started {
  readonly id: string;
  /** The Set-Cookie headers for the browser: the session, and that it is known to this account from now on. */
  readonly setCookies: readonly string[];
}

/**
 * Starts a session. Every way to sign in ends here, after it has made sure who this is and that nothing more, such
 * as a second step, is needed.
 */
export async function startSession(
  { config, clock, log }: { readonly config: Config; readonly clock: Clock; readonly log: Log },
  db: Unit,
  { account, remember, sender, cookies }: Start,
): Promise<Started> {
  const token = newToken();
  const id = sessionIdOf(token);
  if (id === undefined) throw new Error('a new token does not have the form of one');
  const now = secondsOf(clock);
  const seconds = remember ? (await rememberedDays(db, log)) * day : undefined;
  const fingerprint = accountFingerprint(config.key, account);
  const { session, known } = cookiesFor(config.baseUrl);
  const old = sessionIdOf(cookies[session.name] ?? '');

  await transaction(
    db,
    async (trx) => {
      if (old !== undefined) await endSession(trx, old);
      // those that ended by time, or by a change of the password or the address
      await trx
        .deleteFrom('session')
        .where('user_id', '=', account.id)
        .where((eb) => eb.or([eb('ends_at', '<=', now), eb('account_fingerprint', '<>', fingerprint)]))
        .execute();
      await trx
        .insertInto('session')
        .values({
          token_hash: id,
          user_id: account.id,
          account_fingerprint: fingerprint,
          began_at: now,
          used_at: now,
          ends_at: seconds === undefined ? endAfter(now, now) : now + seconds,
          remembered: remember ? 1 : 0,
          address: sender.address,
          browser: sender.browser,
        })
        .execute();
      await noteSignIn(trx, { account: account.id, address: sender.address, succeeded: true, at: now });
      await trx.updateTable('user').set({ last_login_time: now }).where('id', '=', account.id).execute();
    },
    { retryDeadlocks: 2 },
  );
  const browser = rememberBrowser(
    config.key,
    readKnownBrowser(cookies[known.name]),
    plainEmail(account.email),
    dayOf(clock),
  );
  return { id, setCookies: [session.set(token, seconds), known.set(browser, knownFor)] };
}

/** Ends a session for good. It is no error when there is none. */
export async function endSession(db: Unit, id: string): Promise<void> {
  await db.deleteFrom('session').where('token_hash', '=', id).execute();
}
