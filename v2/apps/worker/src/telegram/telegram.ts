import { describeFailure } from '@panel/program';
import { z } from 'zod';
import type { Recipient } from './settings.ts';

/** What became of a message. */
export type Outcome =
  | { readonly result: 'sent'; readonly telegramId: number }
  /** Telegram does not want this message, or this chat. */
  | { readonly result: 'refused'; readonly reason: string }
  /** Nothing can be sent now. `waitSeconds`: how long Telegram wants to be left alone. */
  | { readonly result: 'failed'; readonly reason: string; readonly waitSeconds?: number };

const good = z.object({ ok: z.literal(true), result: z.object({ message_id: z.int().positive() }) });
const bad = z.object({
  ok: z.literal(false),
  description: z.string().catch(''),
  parameters: z
    .object({ retry_after: z.int().min(1).max(86_400).optional().catch(undefined) })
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

/**
 * Sends a message as plain text: what looks like markup in a name stays what it is. Never throws. When no answer comes
 * nobody knows whether the message arrived, and that is a failure, so it may be sent once more.
 */
export async function sendMessage(
  { url, limitMs, recipient }: { readonly url: string; readonly limitMs: number; readonly recipient: Recipient },
  { text, replyTo }: { readonly text: string; readonly replyTo: number | undefined },
): Promise<Outcome> {
  let status: number;
  let body: unknown;
  try {
    const response = await fetch(`${url}/bot${recipient.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: recipient.chat,
        text,
        link_preview_options: { is_disabled: true },
        // the message that it answers can have been deleted
        ...(replyTo !== undefined && { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } }),
      }),
      // for everything, from the connection to the last byte of the answer
      signal: AbortSignal.timeout(limitMs),
      redirect: 'error',
    });
    ({ status } = response);
    body = await response.json();
  } catch (error) {
    const { type, code, message, cause } = describeFailure(error, [recipient.token]);
    const reason = [type, code, message, cause?.code, cause?.message].filter((part) => part !== undefined).join(', ');
    return { result: 'failed', reason: shown(reason, recipient) };
  }
  const sent = good.safeParse(body);
  if (status === 200 && sent.success) return { result: 'sent', telegramId: sent.data.result.message_id };
  const refused = bad.safeParse(body);
  const description = refused.success
    ? shown(refused.data.description, recipient)
    : 'an answer that is none of Telegram';
  const reason = `${status}, ${description}`;
  if (status === 400 && refused.success) return { result: 'refused', reason };
  const waitSeconds = refused.success ? refused.data.parameters?.retry_after : undefined;
  return { result: 'failed', reason, ...(waitSeconds !== undefined && { waitSeconds }) };
}
