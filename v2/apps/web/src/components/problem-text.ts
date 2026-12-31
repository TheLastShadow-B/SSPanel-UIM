import { ApiProblem } from '../api/problem.ts';
import type { ComponentWording } from './wording.ts';

/** Says what went wrong in words for the person, never in those of the error itself. */
export function problemText(error: unknown, wording: ComponentWording): string {
  const { problems } = wording;
  if (!(error instanceof ApiProblem)) return problems.server;
  const text = ((): string => {
    switch (error.status) {
      case 0:
        return problems.noConnection;
      case 401:
        return problems.signedOut;
      case 403:
        return problems.forbidden;
      case 404:
        return problems.notFound;
      case 409:
        return problems.conflict;
      case 422:
        return problems.checkFields;
      case 429:
        return problems.tooMany;
      default:
        return problems.server;
    }
  })();
  // the number leads to the entry in the server's log, so it is shown where only that can help
  return error.status >= 500 && error.requestId !== null ? `${text} ${wording.requestId(error.requestId)}` : text;
}
