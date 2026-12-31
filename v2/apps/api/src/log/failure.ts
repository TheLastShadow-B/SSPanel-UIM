/** What the log says about an unexpected exception. */
export interface Failure {
  readonly type: string;
  readonly code?: string;
  readonly message: string;
  readonly stack: readonly string[];
  readonly cause?: Failure;
}

/** Shorter values are part of ordinary words, and hiding them would make every message unreadable. */
const shortest = 4;

function hide(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) result = result.replaceAll(secret, '[hidden]');
  return result;
}

/**
 * Describes an exception for the log. The message of an exception can repeat what it was working on: a
 * database error names the duplicate value, a parser quotes its input. So every value in `secrets`, which
 * is what the request carried and what the configuration holds, is taken out of it.
 */
export function describeFailure(error: unknown, secrets: Iterable<string>, depth = 0): Failure {
  const values = [...new Set(secrets)].filter((value) => value.length >= shortest).sort((a, b) => b.length - a.length);
  if (!(error instanceof Error)) return { type: typeof error, message: hide(String(error), values), stack: [] };
  const code = 'code' in error && typeof error.code === 'string' ? hide(error.code, values) : undefined;
  return {
    type: hide(error.name, values),
    ...(code !== undefined && { code }),
    message: hide(error.message, values),
    // the first lines of a stack repeat the message
    stack: (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at /.test(line))
      .map((line) => line.trim()),
    ...(error.cause !== undefined && depth < 3 && { cause: describeFailure(error.cause, values, depth + 1) }),
  };
}

function* textsIn(value: unknown): Generator<string> {
  if (typeof value === 'string' || typeof value === 'number') yield String(value);
  else if (typeof value === 'object' && value !== null) for (const inner of Object.values(value)) yield* textsIn(inner);
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '));
  } catch {
    return text;
  }
}

/** Headers with several values in one, any of which can be the secret. */
const composed = new Set(['authorization', 'cookie']);

/**
 * Every value that a request carried, in the forms in which it could turn up in a message. The fixed parts
 * of the route's address are left out: they are no secret, and are needed to understand the message.
 */
export function valuesOf(request: Request, body: string | undefined, route: string | null): string[] {
  const url = new URL(request.url);
  const fixed = new Set(route?.split('/'));
  const parts = url.pathname.split('/').filter((part) => !fixed.has(part));
  parts.push(url.search.slice(1), ...url.search.slice(1).split(/[&=]/));
  for (const [name, value] of request.headers) {
    parts.push(value);
    if (composed.has(name)) parts.push(...value.split(/[\s;,=]+/));
  }
  if (body !== undefined) {
    parts.push(body);
    try {
      parts.push(...textsIn(JSON.parse(body)));
    } catch {
      parts.push(...body.split(/[&=\s"',:;{}[\]]+/));
    }
  }
  return parts.flatMap((part) => [part, decoded(part)]);
}
