/** One wrong field in a request, in the words of the server. */
export interface FieldProblem {
  readonly field: string;
  readonly code: string;
  readonly message: string;
}

/** The body of an error answer: application/problem+json (RFC 9457) with the panel's own additions. */
export interface ProblemBody {
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly errors: readonly FieldProblem[];
  readonly request_id: string | null;
}

/** Codes this client makes up itself, when there is no error answer of the panel to read. */
export const clientCodes = {
  /** Nothing came back: no connection, or the server is down. */
  noConnection: 'no_connection',
  /** Something came back that is not what the description of the API promises. */
  unreadable: 'unreadable_answer',
} as const;

/** A request that did not work. Everything the API client throws, apart from an abort, is one of these. */
export class ApiProblem extends Error {
  override readonly name = 'ApiProblem';
  readonly status: number;
  readonly code: string;
  readonly errors: readonly FieldProblem[];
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

  /** The first message for each field. */
  get fields(): ReadonlyMap<string, string> {
    const first = new Map<string, string>();
    for (const { field, message } of this.errors) if (!first.has(field)) first.set(field, message);
    return first;
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function readField(value: unknown): FieldProblem[] {
  if (!isRecord(value)) return [];
  const field = text(value['field']);
  const message = text(value['message']);
  return field === null || message === null ? [] : [{ field, message, code: text(value['code']) ?? 'invalid' }];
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
