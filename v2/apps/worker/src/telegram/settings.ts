import { readSettings, type Unit } from '@panel/db';

/** The bot that speaks, and the chat in which it does. */
export interface Recipient {
  readonly token: string;
  readonly chat: string;
}

/** Either somebody is told, or there is a reason why not, for the log. It names settings and never what they hold. */
export type Recipients =
  { readonly recipient: Recipient } | { readonly recipient?: undefined; readonly reason: string };

/** What Telegram gives out. The token becomes a part of an address, so it is looked at before it gets there. */
const tokenForm = /^[0-9]{1,20}:[A-Za-z0-9_-]{20,100}$/;
/** The number of a chat, or the name of a public one. */
const chatForm = /^(-?[1-9][0-9]{0,18}|@[A-Za-z][A-Za-z0-9_]{3,31})$/;

/**
 * Who hears of faults. The bot is the one of the old panel. `telegram_chatid` is the group of the customers, so the
 * operators have a setting of their own.
 */
export async function readRecipient(db: Unit): Promise<Recipients> {
  const settings = await readSettings(db, ['telegram_token', 'telegram_operator_chat']);
  const token = settings.text('telegram_token', '').trim();
  const chat = settings.text('telegram_operator_chat', '').trim();
  const empty = Object.entries({ telegram_token: token, telegram_operator_chat: chat }).filter(
    ([, text]) => text === '',
  );
  if (empty.length > 0) return { reason: `the setting ${empty.map(([name]) => name).join(' and ')} is empty` };
  if (!tokenForm.test(token)) return { reason: 'the setting telegram_token must be the token of a bot' };
  if (!chatForm.test(chat)) return { reason: 'the setting telegram_operator_chat must be the number of a chat' };
  return { recipient: { token, chat } };
}
