import { readSettings, type Unit } from '@panel/db';

/** The bot that speaks, and the chat in which it does. */
export interface Recipient {
  readonly token: string;
  readonly chat: string;
}

/** The settings that say who hears of faults. */
export type RecipientSetting = 'telegram_token' | 'telegram_operator_chat' | 'telegram_chatid';

/** Either somebody is told, or there are settings because of which nobody is. Neither they nor the reason say what is in them. */
export type Recipients =
  | { readonly recipient: Recipient; readonly toMend?: undefined; readonly reason?: undefined }
  | { readonly recipient?: undefined; readonly toMend: readonly RecipientSetting[]; readonly reason: string };

/** What Telegram gives out. The token becomes a part of an address, so it is looked at before it gets there. */
const tokenForm = /^[0-9]{1,20}:[A-Za-z0-9_-]{20,100}$/;
/** The number of a chat. Below 0 it is a group. */
const chatForm = /^-?[1-9][0-9]{0,18}$/;
/** Any whole number, as it may stand in an old setting. */
const numberForm = /^-?[0-9]{1,30}$/;

/**
 * Who hears of faults. The bot is the one of the old panel. Its `telegram_chatid` is the group of the customers, so the
 * operators have a setting of their own, and when that one is empty nobody is told: the group never takes its place.
 * And it is never the same chat. A public chat has a name besides its number, and only Telegram knows which belong
 * together, so the operators' chat is given by its number, and while the group of the customers is not, nobody is told.
 */
export async function readRecipient(db: Unit): Promise<Recipients> {
  const settings = await readSettings(db, ['telegram_token', 'telegram_operator_chat', 'telegram_chatid']);
  const token = settings.text('telegram_token', '').trim();
  const chat = settings.text('telegram_operator_chat', '').trim();
  const group = settings.text('telegram_chatid', '').trim();

  const wrong: (readonly [RecipientSetting, string])[] = [];
  if (token === '') wrong.push(['telegram_token', 'is empty']);
  else if (!tokenForm.test(token)) wrong.push(['telegram_token', 'must be the token of a bot']);
  if (chat === '') wrong.push(['telegram_operator_chat', 'is empty']);
  else if (!chatForm.test(chat)) {
    const what = 'must be the number of a chat, and not its name; docs/health.md says how to find it';
    wrong.push(['telegram_operator_chat', what]);
  } else if (numberForm.test(group) && BigInt(group) === BigInt(chat)) {
    wrong.push(['telegram_operator_chat', 'is the group of the customers in telegram_chatid']);
  }
  if (group !== '' && !numberForm.test(group)) {
    const what = 'must be the number of a chat, because nobody can tell whether a name is the chat of the operators';
    wrong.push(['telegram_chatid', what]);
  }
  if (wrong.length === 0) return { recipient: { token, chat } };
  return {
    toMend: wrong.map(([name]) => name),
    reason: wrong.map((parts) => parts.join(' ')).join(', and '),
  };
}
