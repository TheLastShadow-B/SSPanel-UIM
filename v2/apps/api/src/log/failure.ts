export { describeFailure, type Failure } from '@panel/program';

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
