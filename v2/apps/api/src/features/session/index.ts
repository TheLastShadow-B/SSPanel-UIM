import { newSession, session as answer } from '@panel/contract';
import type { z } from 'zod';
import { csrfToken } from '../../access/forgery.ts';
import { ProblemError } from '../../errors/problem.ts';
import type { Feature } from '../../routing/feature.ts';
import { defineRoute } from '../../routing/route.ts';
import type { Services } from '../../services.ts';
import { cookiesFor } from '../../sessions/cookie.ts';
import { endSession } from '../../sessions/session.ts';
import { signIn } from './sign-in.ts';

const notSignedIn = (): ProblemError =>
  new ProblemError('not_signed_in', { headers: { 'www-authenticate': 'Bearer' } });

async function describe({ config, database }: Services, id: string): Promise<z.input<typeof answer>> {
  const found = await database
    .unit({ newest: true })
    .selectFrom('session')
    .innerJoin('user', 'user.id', 'session.user_id')
    .select(['user.id', 'user.user_name', 'user.email', 'user.is_admin', 'user.is_banned', 'user.banned_reason'])
    .select('session.ends_at')
    .where('session.token_hash', '=', id)
    .executeTakeFirst();
  // it ended a moment ago
  if (!found) throw notSignedIn();
  const banned = found.is_banned !== 0;
  return {
    data: {
      account: {
        id: Number(found.id),
        name: found.user_name,
        email: found.email,
        operator: found.is_admin !== 0,
        banned,
        banned_reason: banned && found.banned_reason !== '' ? found.banned_reason : null,
      },
      ends_at: new Date(found.ends_at * 1000).toISOString(),
      csrf_token: csrfToken(config.key, id),
    },
  };
}

const start = defineRoute(
  {
    method: 'post',
    path: '/api/v1/session',
    access: 'public',
    onlyFromOwnPages: true,
    // an email address and a password need far less, and a waiting try holds its body
    bodyLimit: 8 * 1024,
    summary: 'Sign in with an email address and a password',
    body: newSession,
    answers: { 200: { description: 'Signed in; the session is in the cookie', schema: answer } },
  },
  async (call) => {
    const { id, setCookies } = await signIn(call);
    return { status: 200, body: await describe(call.services, id), headers: { 'set-cookie': setCookies } };
  },
);

const read = defineRoute(
  {
    method: 'get',
    path: '/api/v1/session',
    access: 'session',
    summary: 'Who is signed in, until when, and the token for X-CSRF-Token',
    answers: { 200: { description: 'The session', schema: answer } },
  },
  async ({ principal, services }) => {
    if (principal?.session === undefined) throw notSignedIn();
    return { status: 200, body: await describe(services, principal.session) };
  },
);

const end = defineRoute(
  {
    method: 'delete',
    path: '/api/v1/session',
    access: 'session',
    summary: 'Sign out. It is no error when nobody is signed in',
    answers: { 204: { description: 'Nobody is signed in in this browser any more', schema: null } },
  },
  async ({ principal, services, db }) => {
    if (principal?.session !== undefined) await endSession(db, principal.session);
    return {
      status: 204,
      body: undefined,
      headers: { 'set-cookie': cookiesFor(services.config.baseUrl).session.remove() },
    };
  },
);

export const session: Feature = { name: 'session', routes: [start, read, end] };
