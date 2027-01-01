import type { FieldProblem, Problem, ProblemCode } from '@panel/contract';
import { isRecord } from './read.ts';

/** Which field is wrong and why, by a code. The server's own sentence about it is left out: the page has its own words. */
export type FieldFault = Pick<FieldProblem, 'field' | 'code'>;

/** What this client keeps of an error answer: application/problem+json (RFC 9457) with the panel's own additions. */
export interface ProblemBody extends Pick<Problem, 'title' | 'status'> {
  /** One of the panel's, one of `clientCodes`, or `http_502` for an answer that somebody else gave. */
  readonly code: string;
  readonly errors: readonly FieldFault[];
  readonly request_id: string | null;
}

/** Codes this client makes up itself, when there is no error answer of the panel to read. */
export const clientCodes = {
  /** Nothing came back: no connection, or the server is down. */
  noConnection: 'no_connection',
  /** Something came back that is not what the description of the API promises. */
  unreadable: 'unreadable_answer',
} as const;

export type KnownCode = ProblemCode | (typeof clientCodes)[keyof typeof clientCodes];

/** A request that did not work. Everything the API client throws, apart from an abort, is one of these. */
export class ApiProblem extends Error {
  override readonly name = 'ApiProblem';
  readonly status: number;
  readonly code: string;
  readonly errors: readonly FieldFault[];
  readonly requestId: string | null;
  /** How long the server asked to wait, if it did. */
  readonly retryAfterSeconds: number | null;

  constructor(body: ProblemBody, retryAfterSeconds: number | null = null, cause?: unknown) {
    super(body.title, { cause });
    this.status = body.status;
    this.code = body.code;
    this.errors = body.errors;
    this.requestId = body.request_id;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** The code of the first thing that is wrong with each field. */
  get fields(): ReadonlyMap<string, string> {
    const first = new Map<string, string>();
    for (const { field, code } of this.errors) if (!first.has(field)) first.set(field, code);
    return first;
  }
}

/** Whether a request failed for this reason. The code says it; one status can stand for several reasons. */
export const failedWith = (error: unknown, ...codes: readonly KnownCode[]): error is ApiProblem =>
  error instanceof ApiProblem && codes.some((code) => code === error.code);

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function readField(value: unknown): FieldFault[] {
  if (!isRecord(value)) return [];
  const field = text(value['field']);
  return field === null ? [] : [{ field, code: text(value['code']) ?? 'invalid' }];
}

/** Reads an error answer. The status line is what counts; a proxy in between may have sent a page of its own. */
export function readProblem(status: number, body: unknown): ProblemBody {
  const known = isRecord(body) ? body : {};
  const errors = known['errors'];
  return {
    title: text(known['title']) ?? `status ${status}`,
    status,
    code: text(known['code']) ?? `http_${status}`,
    errors: Array.isArray(errors) ? errors.flatMap(readField) : [],
    request_id: text(known['request_id']),
  };
}

/** A wait of up to this many seconds is for the page to sit through, a longer one for the person to hear of. */
export const fewSeconds = 5;
