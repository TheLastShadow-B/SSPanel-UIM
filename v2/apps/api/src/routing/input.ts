import type { FieldProblem } from '@panel/contract';
import type { Context } from 'hono';
import { z } from 'zod';
import { ProblemError } from '../errors/problem.ts';
import type { Definition } from './route.ts';

/** Reads the whole body, and stops as soon as it is larger than allowed. */
export async function readBody(request: Request, limit: number): Promise<Uint8Array> {
  if (Number(request.headers.get('content-length') ?? 0) > limit) throw new ProblemError('body_too_large');
  const body: ReadableStream<Uint8Array> | null = request.body;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new ProblemError('body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function parseJsonBody(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    // the parser's message quotes the body, so it goes nowhere
    throw new ProblemError('invalid_json');
  }
}

export const isJson = (contentType: string): boolean => /^application\/json\s*(;|$)/i.test(contentType);

const { localeError } = z.locales.zhCN();

const codes: Readonly<Record<string, string>> = {
  too_big: 'too_large',
  too_small: 'too_small',
  invalid_type: 'invalid_type',
  invalid_format: 'invalid_format',
  invalid_value: 'not_allowed',
  unrecognized_keys: 'unknown_field',
};

function valueAt(value: unknown, path: readonly PropertyKey[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

function fieldProblems(error: z.ZodError, given: unknown): FieldProblem[] {
  return error.issues.flatMap((issue) => {
    const missing = issue.code === 'invalid_type' && valueAt(given, issue.path) === undefined;
    const code = missing ? 'required' : (codes[issue.code] ?? 'invalid');
    // the message would list the names that were sent; the field says it already
    const paths = issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...issue.path, key]) : [issue.path];
    return paths.map((path) => ({
      field: path.map(String).join('.'),
      code,
      message: missing ? '必填' : issue.message,
    }));
  });
}

export interface Input {
  readonly params: unknown;
  readonly query: unknown;
  readonly body: unknown;
}

/** Checks everything that a request brings against the route's schemas, and reports all that is wrong at once. */
export function checkInput(route: Definition, context: Context, body: unknown): Input {
  const errors: FieldProblem[] = [];
  const check = (schema: z.ZodType | undefined, given: unknown): unknown => {
    if (!schema) return undefined;
    const result = schema.safeParse(given, { error: localeError });
    if (result.success) return result.data;
    errors.push(...fieldProblems(result.error, given));
    return undefined;
  };
  const query = Object.fromEntries(
    Object.entries(context.req.queries()).map(([key, values]) => [key, values?.length === 1 ? values[0] : values]),
  );
  const input = {
    params: check(route.params, context.req.param()),
    query: check(route.query, query),
    body: check(route.body, body),
  };
  if (errors.length > 0) throw new ProblemError('validation_failed', { errors });
  return input;
}
