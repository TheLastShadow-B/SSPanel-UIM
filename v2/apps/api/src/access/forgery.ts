import { createHmac, timingSafeEqual } from 'node:crypto';
import { ProblemError } from '../errors/problem.ts';

/** Methods that only read. Everything else changes something. */
const reading = new Set(['GET', 'HEAD', 'OPTIONS']);
export const changesState = (method: string): boolean => !reading.has(method);

/** Called by nodes, customers' apps, payment services and bots, never by a page of the panel. */
const exempt = ['/mod_mu', '/sub', '/payment/notify', '/callback'];
export const isForPrograms = (path: string): boolean =>
  exempt.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));

/** The key of a request that has one: `Authorization: Bearer <key>`. */
export function bearerKey(headers: Headers): string | undefined {
  return /^Bearer +(\S.*)$/i.exec(headers.get('authorization') ?? '')?.[1];
}

/** Refuses a request unless the browser says that a page of the panel sent it. */
export function refuseForeignPage(headers: Headers, baseUrl: string): void {
  const site = headers.get('sec-fetch-site');
  // "none" is the user's own doing, such as a bookmark
  if (site === 'same-origin' || site === 'none') return;
  // a neighbour under the same domain is not the panel, unless the origin says that it is
  if ((site === null || site === 'same-site') && headers.get('origin') === baseUrl) return;
  throw new ProblemError('cross_site_request');
}

/**
 * Refuses a request that another website made the browser send. Applies to requests that change something
 * and carry a cookie. A request with a key is judged by the key alone: a browser never adds one by itself.
 */
export function refuseForgedRequest({ method, headers }: Request, path: string, baseUrl: string): void {
  if (!changesState(method) || !headers.has('cookie') || isForPrograms(path)) return;
  if (bearerKey(headers) === undefined) refuseForeignPage(headers, baseUrl);
}

/** The token that belongs to a login. It is calculated from the login, so it lives exactly as long as that. */
export const csrfToken = (key: string, session: string): string =>
  createHmac('sha256', key).update(`csrf\0${session}`).digest('base64url');

export function refuseWrongCsrfToken(headers: Headers, key: string, session: string): void {
  const given = Buffer.from(headers.get('x-csrf-token') ?? '');
  const expected = Buffer.from(csrfToken(key, session));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new ProblemError('invalid_csrf_token');
  }
}
