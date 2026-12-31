import { isIP } from 'node:net';
import type { Clock } from '@panel/core';
import { readSettings, type Database, type Unit } from '@panel/db';
import type { Authenticate } from '../access/principal.ts';
import type { Config } from '../config/config.ts';
import { cookieFor } from './cookie.ts';
import { endAfter, endSession, secondsOf } from './session.ts';
import { accountFingerprint, isSame, sessionIdOf } from './token.ts';

/** How often "last used" is written at most, in seconds. */
const writeEvery = 60;

/** Customers often reach the panel through a node, so its address says nothing about who they are. */
async function belongsToNode(db: Unit, address: string): Promise<boolean> {
  const column = isIP(address) === 6 ? 'ipv6' : 'ipv4';
  return (await db.selectFrom('node').select('id').where(column, '=', address).limit(1).execute()).length > 0;
}

/**
 * Finds out who is calling from the cookie of a session. The session, the account and the settings are read for
 * every request, from the server that is written to, so that every change counts at once.
 */
export function authenticateBySession({
  config,
  clock,
  database,
}: {
  readonly config: Config;
  readonly clock: Clock;
  readonly database: Database;
}): Authenticate {
  const cookie = cookieFor(config.baseUrl);
  return async (credentials, sender) => {
    const token = credentials.kind === 'cookies' ? credentials.cookies[cookie.name] : undefined;
    const id = token === undefined ? undefined : sessionIdOf(token);
    if (id === undefined) return undefined;

    const db = database.unit({ newest: true });
    const now = secondsOf(clock);
    const [found, settings] = await Promise.all([
      db
        .selectFrom('session')
        .innerJoin('user', 'user.id', 'session.user_id')
        .select(['session.account_fingerprint', 'session.began_at', 'session.used_at', 'session.ends_at'])
        .select(['session.remembered', 'session.address', 'session.browser'])
        .select(['user.id', 'user.email', 'user.pass', 'user.is_admin', 'user.is_banned'])
        .where('session.token_hash', '=', id)
        .executeTakeFirst(),
      readSettings(db, ['enable_login_bind_ip', 'enable_login_bind_device']),
    ]);
    if (!found || now >= found.ends_at) return undefined;
    if (!isSame(found.account_fingerprint, accountFingerprint(config.key, found))) return undefined;

    const isOther =
      (settings.yesOrNo('enable_login_bind_device', true) && found.browser !== sender.browser) ||
      (settings.yesOrNo('enable_login_bind_ip', false) &&
        found.address !== sender.address &&
        !(await belongsToNode(db, sender.address)));
    if (isOther) {
      await endSession(db, id);
      return undefined;
    }

    if (now - found.used_at >= writeEvery) {
      await db
        .updateTable('session')
        .set({ used_at: now, ...(found.remembered === 0 && { ends_at: endAfter(now, found.began_at) }) })
        .where('token_hash', '=', id)
        .where('used_at', '<', now)
        .execute();
    }
    const banned = found.is_banned !== 0;
    return {
      id: `customer:${found.id}`,
      grants: found.is_admin !== 0 && !banned ? 'full' : {},
      customer: { id: Number(found.id) },
      session: id,
      banned,
    };
  };
}
