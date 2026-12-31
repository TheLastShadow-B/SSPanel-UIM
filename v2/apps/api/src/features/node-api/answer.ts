import { matchesEtag, nodeAnswer, toPhpJson, type PhpArrayValue, type PhpValue } from '@panel/legacy';
import type { RawReply } from '../../routing/raw.ts';

interface More {
  readonly status?: number;
  readonly headers?: RawReply['headers'];
}

/** An answer as the old panel's `withJson` writes it. */
export const json = (value: PhpValue, { status = 200, headers = [] }: More = {}): RawReply => ({
  status,
  headers: [['Content-Type', 'application/json'], ...headers],
  body: toPhpJson(value),
});

/** It worked. */
export const done = (message: string): RawReply => json({ ret: 1, msg: message });

/** It did not. Nodes look at `ret`, so the status is 200 where nothing else is said. */
export const refused = (message: string, status = 200): RawReply => json({ ret: 0, msg: message }, { status });

/**
 * Data that a node asks for again and again. When it has the same already, the answer is 304 with no header at all,
 * and no body.
 */
export function dataWithEtag(request: Request, data: PhpArrayValue): RawReply {
  const { body, etag } = nodeAnswer(data);
  if (matchesEtag(etag, request.headers.get('if-none-match'))) return { status: 304, headers: [], body: '' };
  return {
    status: 200,
    headers: [
      ['Content-Type', 'application/json'],
      ['ETag', etag],
    ],
    body,
  };
}
