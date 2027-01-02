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
