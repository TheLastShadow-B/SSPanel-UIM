import { problems, type FieldProblem, type Problem, type ProblemCode, type Scope } from '@panel/contract';

export interface ProblemDetails {
  readonly errors?: readonly FieldProblem[];
  readonly required?: Scope;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Throw it anywhere in a request to end the request with this answer. Its details are sent: put nothing secret in them. */
export class ProblemError extends Error {
  override readonly name = 'ProblemError';
  readonly code: ProblemCode;
  readonly details: ProblemDetails;

  constructor(code: ProblemCode, details: ProblemDetails = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

export function problemResponse({ code, details }: ProblemError, requestId: string): Response {
  const { status, title } = problems[code];
  const body: Problem = {
    type: 'about:blank',
    title,
    status,
    code,
    ...(details.errors && { errors: [...details.errors] }),
    ...(details.required && { required: { ...details.required } }),
    request_id: requestId,
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...details.headers,
      'content-type': 'application/problem+json',
      'cache-control': 'no-store',
      'x-request-id': requestId,
    },
  });
}
