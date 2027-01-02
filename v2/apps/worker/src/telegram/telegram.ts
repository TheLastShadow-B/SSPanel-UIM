import { request as requestHttp, type IncomingMessage } from 'node:http';
import { request as requestHttps } from 'node:https';
import { text as readText } from 'node:stream/consumers';
import { describeFailure, type Recipient } from '@panel/program';
import { z } from 'zod';

/** What became of a message. */
export type Outcome =
  | { readonly result: 'sent'; readonly telegramId: number }
  /** Telegram does not want this message, or this chat. */
  | { readonly result: 'refused'; readonly reason: string }
  /** It went out, and nobody knows whether Telegram took it: the answer was lost, or is none of Telegram. */
  | { readonly result: 'unknown'; readonly reason: string }
  | Failed;
/** Nothing can be sent now, and Telegram does not have it. `waitSeconds`: how long it wants to be left alone. */
export interface Failed {
  readonly result: 'failed';
  readonly reason: string;
  readonly waitSeconds?: number;
}

/** How to reach Telegram, and as whom. */
interface Way {
  readonly url: string;
  /** For one request, from the connection to the last byte of the answer. */
  readonly limitMs: number;
  readonly recipient: Recipient;
}

const good = z.object({ ok: z.literal(true), result: z.object({ message_id: z.int().positive() }) });
const known = z.object({ ok: z.literal(true) });
const bad = z.object({
  ok: z.literal(false),
  description: z.string().catch(''),
  parameters: z
    .object({ retry_after: z.int().min(1).optional().catch(undefined) })
    .optional()
    .catch(undefined),
});

/** What others wrote, made short and without the key of the bot, for the log. */
const shown = (text: string, { token }: Recipient): string =>
  text
    .slice(0, 1000)
    .replaceAll(token, '[hidden]')
    .replaceAll(/\p{Cc}+/gu, ' ')
    .slice(0, 200);

type Answer =
  | { readonly status: number; readonly body: string }
  /** `isOut`: everything was sent before it went wrong, so the other side may have it. */
  | { readonly isOut: boolean; readonly error: unknown };

/**
 * Asks once, and never throws. This is no `fetch`, because that does not tell whether the question had left when
 * something went wrong. Each one has a connection of its own: one that was kept open can be gone without a word, and
 * then it would look as if the question had left.
 */
async function ask(address: string, question: string, limit: AbortSignal): Promise<Answer> {
  let isOut = false;
  try {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const open = address.startsWith('https:') ? requestHttps : requestHttp;
      const headers = { 'content-type': 'application/json', 'content-length': Buffer.byteLength(question) };
      open(address, { method: 'POST', headers, agent: false, signal: limit })
        .on('finish', () => {
          isOut = true;
        })
        .on('response', resolve)
        .on('error', reject)
        .end(question);
    });
    return { status: response.statusCode ?? 0, body: await readText(response) };
  } catch (error) {
    return { isOut, error };
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** An answer, or why there is none. */
type Said = { readonly status: number; readonly body: unknown } | { readonly isOut: boolean; readonly reason: string };

async function call({ url, limitMs, recipient }: Way, method: string, question: object): Promise<Said> {
  const limit = AbortSignal.timeout(limitMs);
  const answer = await ask(`${url}/bot${recipient.token}/${method}`, JSON.stringify(question), limit);
  if (!('error' in answer)) return { status: answer.status, body: parse(answer.body) };
  const { type, code, message, cause } = describeFailure(answer.error, [recipient.token]);
  const parts = limit.aborted
    ? [`no answer within ${limitMs} ms`]
    : [type, code, message, cause?.code, cause?.message].filter((part) => part !== undefined);
  return { isOut: answer.isOut, reason: shown(parts.join(', '), recipient) };
}

/** What Telegram says when it does not do something. Undefined: it is somebody else who says it. */
function readRefusal(body: unknown, status: number, recipient: Recipient): Failed | undefined {
  const refused = bad.safeParse(body);
  if (!refused.success) return undefined;
  const { description, parameters } = refused.data;
  const waitSeconds = parameters?.retry_after;
  return {
    result: 'failed',
    reason: `${status}, ${shown(description, recipient)}`,
    ...(waitSeconds !== undefined && { waitSeconds }),
  };
}
const ofSomebodyElse = (status: number): string => `${status}, an answer that is none of Telegram`;

/**
 * Asks Telegram who the bot is, which changes nothing. So it tells whether Telegram is there when a message would come
 * twice. Never throws.
 */
export async function askWhoItIs(way: Way): Promise<{ readonly result: 'there' } | Failed> {
  const answer = await call(way, 'getMe', {});
  if ('reason' in answer) return { result: 'failed', reason: answer.reason };
  const { status, body } = answer;
  if (status === 200 && known.safeParse(body).success) return { result: 'there' };
  return readRefusal(body, status, way.recipient) ?? { result: 'failed', reason: ofSomebodyElse(status) };
}

/** Sends a message as plain text: what looks like markup in a name stays what it is. Never throws. */
export async function sendMessage(
  way: Way,
  { text, replyTo }: { readonly text: string; readonly replyTo: number | undefined },
): Promise<Outcome> {
  const question = {
    chat_id: way.recipient.chat,
    text,
    link_preview_options: { is_disabled: true },
    // the message that it answers can have been deleted
    ...(replyTo !== undefined && { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }),
  };
  const answer = await call(way, 'sendMessage', question);
  if ('reason' in answer) return { result: answer.isOut ? 'unknown' : 'failed', reason: answer.reason };
  const { status, body } = answer;
  const sent = good.safeParse(body);
  if (status === 200 && sent.success) return { result: 'sent', telegramId: sent.data.result.message_id };
  const refusal = readRefusal(body, status, way.recipient);
  if (!refusal) return { result: 'unknown', reason: ofSomebodyElse(status) };
  return status === 400 ? { result: 'refused', reason: refusal.reason } : refusal;
}
