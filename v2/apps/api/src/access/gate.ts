import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { ProblemError } from '../errors/problem.ts';
import type { Access } from '../routing/route.ts';
import type { Services } from '../services.ts';
import { canonicalAddress } from './address.ts';
import { bearerKey, changesState, refuseWrongCsrfToken } from './forgery.ts';
import { allows, browserOf, type Credentials, type Principal } from './principal.ts';

function credentialsOf(context: Context): Credentials | undefined {
  const key = bearerKey(context.req.raw.headers);
  if (key !== undefined) return { kind: 'key', key };
  const cookies = getCookie(context);
  return Object.keys(cookies).length > 0 ? { kind: 'cookies', cookies } : undefined;
}

/** Lets a request through to a route, or ends it with 401 or 403. Returns who is calling, if that matters. */
export async function admit(
  access: Access,
  context: Context,
  services: Services,
  address: string,
): Promise<Principal | undefined> {
  if (access === 'public') return undefined;
  const { headers } = context.req.raw;
  const credentials = credentialsOf(context);
  const sender = { address: canonicalAddress(address), browser: browserOf(headers) };
  const principal = credentials && (await services.authenticate(credentials, sender));
  if (!principal && access === 'session') return undefined;
  if (!principal) throw new ProblemError('not_signed_in', { headers: { 'www-authenticate': 'Bearer' } });
  // Reading needs no token. One that comes along says which login the page means, and the browser can have another one
  // by now: somebody else signed in in a second tab. Without this the page would show their data as its own.
  if (credentials.kind === 'cookies' && (changesState(context.req.method) || headers.has('x-csrf-token'))) {
    // a login without a session cannot have a token, so it cannot change anything
    if (principal.session === undefined) throw new ProblemError('invalid_csrf_token');
    refuseWrongCsrfToken(headers, services.config.key, principal.session);
  }
  if (access === 'session') return principal;
  if (principal.banned === true) throw new ProblemError('account_banned');
  if (access === 'customer') {
    if (!principal.customer) throw new ProblemError('customers_only');
  } else if (!allows(principal.grants, access.module, access.level)) {
    throw new ProblemError('insufficient_scope', {
      required: access,
      headers: { 'www-authenticate': `Bearer error="insufficient_scope", scope="${access.module}:${access.level}"` },
    });
  }
  return principal;
}
