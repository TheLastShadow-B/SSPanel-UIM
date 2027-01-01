import { ApiProblem, fewSeconds, type KnownCode } from '../api/problem.ts';
import type { ComponentWording } from './wording.ts';

type Words = ComponentWording['problems'];

/** What each reason is called. A status alone says too little: 401 is a wrong password as well as an ended session. */
const byCode: Readonly<Partial<Record<KnownCode, Exclude<keyof Words, 'tooOften'>>>> = {
  no_connection: 'noConnection',
  not_signed_in: 'signedOut',
  wrong_email_or_password: 'wrongPassword',
  second_step_required: 'secondStep',
  account_banned: 'banned',
  insufficient_scope: 'forbidden',
  customers_only: 'forbidden',
  cross_site_request: 'foreignPage',
  invalid_csrf_token: 'outdated',
  not_found: 'notFound',
  conflict: 'conflict',
  validation_failed: 'checkFields',
  too_many_requests: 'tooMany',
  too_busy: 'tooBusy',
  unavailable: 'unavailable',
};
const known = new Map<string, Exclude<keyof Words, 'tooOften'>>(Object.entries(byCode));

/** What the server can find wrong with one field. */
const byFieldCode = new Map<string, keyof ComponentWording['fieldProblems']>([
  ['required', 'required'],
  ['too_large', 'tooLarge'],
  ['too_small', 'tooSmall'],
  ['invalid_format', 'format'],
  ['not_allowed', 'choice'],
]);

/** Better words of a page for what can be wrong with a field of its own, by the code: `{ taken: '…' }`. */
export type FieldWords = Readonly<Record<string, string>>;

/** Says what is wrong with one field. */
export function fieldText(code: string, wording: ComponentWording, own: FieldWords = {}): string {
  const better = Object.hasOwn(own, code) ? own[code] : undefined;
  return better ?? wording.fieldProblems[byFieldCode.get(code) ?? 'other'];
}

/** Says what went wrong in words for the person, never in those of the error itself. */
export function problemText(error: unknown, wording: ComponentWording): string {
  const { problems } = wording;
  if (!(error instanceof ApiProblem)) return problems.server;
  const { code, requestId, retryAfterSeconds } = error;
  if (code === 'too_many_requests' && retryAfterSeconds !== null && retryAfterSeconds > fewSeconds) {
    return problems.tooOften(Math.ceil(retryAfterSeconds / 60));
  }
  const words = known.get(code);
  if (words !== undefined) return problems[words];
  // the number leads to the entry in the server's log, so it is shown where only that can help
  return error.status >= 500 && requestId !== null ? wording.requestId(problems.server, requestId) : problems.server;
}
