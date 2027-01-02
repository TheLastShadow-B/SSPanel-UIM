import { readSettings, type Unit } from '@panel/db';

/** The bot that speaks, and the chat in which it does. */
export interface Recipient {
  readonly token: string;
  readonly chat: string;
}

/** The settings that say who hears of faults. */
export type RecipientSetting = 'telegram_token' | 'telegram_operator_chat';

/** Either somebody is told, or there are settings because of which nobody is. Neither they nor the reason say what is in them. */
export type Recipients =
  | { readonly recipient: Recipient; readonly toMend?: undefined; readonly reason?: undefined }
  | { readonly recipient?: undefined; readonly toMend: readonly RecipientSetting[]; readonly reason: string };

/** What Telegram gives out. The token becomes a part of an address, so it is looked at before it gets there. */
const tokenForm = /^[0-9]{1,20}:[A-Za-z0-9_-]{20,100}$/;
/** The number of a chat, or the name of a public one. */
const chatForm = /^(-?[1-9][0-9]{0,18}|@[A-Za-z][A-Za-z0-9_]{3,31})$/;

/**
 * Who hears of faults. The bot is the one of the old panel. Its `telegram_chatid` is the group of the customers, so the
 * operators have a setting of their own, and when that one is empty nobody is told: the group never takes its place.
 */
export async function readRecipient(db: Unit): Promise<Recipients> {
  const settings = await readSettings(db, ['telegram_token', 'telegram_operator_chat']);
  const token = settings.text('telegram_token', '').trim();
  const chat = settings.text('telegram_operator_chat', '').trim();
  const looked: readonly (readonly [RecipientSetting, string, RegExp, string])[] = [
    ['telegram_token', token, tokenForm, 'the token of a bot'],
    ['telegram_operator_chat', chat, chatForm, 'the number of a chat'],
  ];
  const wrong = looked.filter(([, text, form]) => !form.test(text));
  if (wrong.length === 0) return { recipient: { token, chat } };
  return {
    toMend: wrong.map(([name]) => name),
    reason: wrong
      .map(([name, text, , what]) => `${name} ${text === '' ? 'is empty' : `must be ${what}`}`)
      .join(', and '),
  };
}
