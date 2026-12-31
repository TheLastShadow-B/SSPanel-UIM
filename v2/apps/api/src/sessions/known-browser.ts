import { createHmac, randomBytes } from 'node:crypto';
import type { Clock } from '@panel/core';
import { isSame } from './token.ts';

/** How many accounts a browser is remembered for. The one that signed in longest ago is dropped first. */
const most = 5;
const days = 180;
const daySeconds = 24 * 3600;
/** How long the browser keeps the cookie, in seconds. */
export const knownFor = days * daySeconds;

/** The day, counted from 1970. */
export const dayOf = (clock: Clock): number => Math.floor(clock.now().getTime() / (daySeconds * 1000));

/** An account that has signed in with a browser, and on which day it did so last. */
interface Mark {
  readonly day: number;
  readonly text: string;
}

/**
 * What the cookie of a known browser says: a random number for the browser, and for each account that has signed in
 * with it a day and a mark. A mark can only be made with the key of the panel, and it fits this browser, this account
 * and this day alone. Nobody can read from it which account that is, and it gives no access: it only decides which
 * limits count.
 *
 * An account stands for its email address here, as `plainEmail` writes it. So a try can be told apart before the
 * database is asked. Whoever gets a new address is known again after the next sign-in.
 */
export interface KnownBrowser {
  readonly number: string;
  /** The account that signed in last comes last. */
  readonly marks: readonly Mark[];
}

const form = new RegExp(`^[\\w-]{22}(\\.\\d{1,6}\\.[\\w-]{22}){1,${most}}$`);

export function readKnownBrowser(cookie: string | undefined): KnownBrowser | undefined {
  if (cookie === undefined || !form.test(cookie)) return undefined;
  const [number = '', ...rest] = cookie.split('.');
  const marks: Mark[] = [];
  for (let i = 0; i < rest.length; i += 2) marks.push({ day: Number(rest[i]), text: rest[i + 1] ?? '' });
  return { number, marks };
}

function markOf(key: string, browser: string, email: string, day: number): string {
  const own = createHmac('sha256', key).update('known browsers').digest();
  const mark = createHmac('sha256', own).update(JSON.stringify([browser, email, day]));
  return mark.digest().subarray(0, 16).toString('base64url');
}

/** The browser counts the days from the hour of the sign-in, so the last day counts to its end. */
const isOver = ({ day }: Mark, today: number): boolean => today - day > days;

/** Whether this browser has signed in to this account in the last 180 days. */
export function knows(key: string, { number, marks }: KnownBrowser, email: string, today: number): boolean {
  return marks.some((mark) => !isOver(mark, today) && isSame(mark.text, markOf(key, number, email, mark.day)));
}

/** The cookie after this browser has signed in to this account today. */
export function remember(key: string, browser: KnownBrowser | undefined, email: string, today: number): string {
  const number = browser?.number ?? randomBytes(16).toString('base64url');
  const others = (browser?.marks ?? []).filter(
    (mark) => !isOver(mark, today) && mark.text !== markOf(key, number, email, mark.day),
  );
  const marks = [...others.slice(1 - most), { day: today, text: markOf(key, number, email, today) }];
  return [number, ...marks.flatMap(({ day, text }) => [day, text])].join('.');
}
