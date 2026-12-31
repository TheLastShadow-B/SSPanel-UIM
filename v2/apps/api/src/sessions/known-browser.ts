import { createHmac, randomBytes } from 'node:crypto';
import { isSame } from './token.ts';

/** How many accounts a browser is remembered for. The one that signed in longest ago is dropped first. */
const most = 5;
/** How long the browser keeps the cookie, in seconds: 180 days. */
export const knownFor = 180 * 24 * 3600;

/**
 * What the cookie of a known browser says: a random number for the browser, and a mark for each account that has
 * signed in with it. A mark can only be made with the key of the panel, and it fits this browser and this account
 * alone. Nobody can read from it which account that is, and it gives no access: it only decides which limits count.
 *
 * An account stands for its email address here, as `plainEmail` writes it. So a try can be told apart before the
 * database is asked. Whoever gets a new address is known again after the next sign-in.
 */
export interface KnownBrowser {
  readonly number: string;
  /** The account that signed in last comes last. */
  readonly marks: readonly string[];
}

const form = new RegExp(`^[\\w-]{22}(\\.[\\w-]{22}){1,${most}}$`);

export function readKnownBrowser(cookie: string | undefined): KnownBrowser | undefined {
  if (cookie === undefined || !form.test(cookie)) return undefined;
  const [number = '', ...marks] = cookie.split('.');
  return { number, marks };
}

function markOf(key: string, browser: string, email: string): string {
  const own = createHmac('sha256', key).update('known browsers').digest();
  const mark = createHmac('sha256', own).update(JSON.stringify([browser, email]));
  return mark.digest().subarray(0, 16).toString('base64url');
}

/** Whether this browser has signed in to this account before. */
export function knows(key: string, { number, marks }: KnownBrowser, email: string): boolean {
  const mark = markOf(key, number, email);
  return marks.some((one) => isSame(one, mark));
}

/** The cookie after this browser has signed in to this account. */
export function remember(key: string, browser: KnownBrowser | undefined, email: string): string {
  const number = browser?.number ?? randomBytes(16).toString('base64url');
  const mark = markOf(key, number, email);
  const others = (browser?.marks ?? []).filter((one) => one !== mark);
  return [number, ...others.slice(1 - most), mark].join('.');
}
