import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { readRecipient } from './recipient.ts';

const { database } = await testDatabase();
const db = database.unit({ newest: true });
const token = '123456789:made-up-token-of-the-tests_AAAAAAAAAAAA';

async function found(settings: Readonly<Record<string, string>>) {
  const names = ['telegram_token', 'telegram_operator_chat', 'telegram_chatid'];
  await db.deleteFrom('config').where('item', 'in', names).execute();
  for (const [item, value] of Object.entries(settings)) {
    await db.insertInto('config').values({ item, value, class: 'im' }).execute();
  }
  return readRecipient(db);
}

test.each(['-1001234567890', '123456789', '@operators_of_it', ' -1001234567890 '])('a chat: %j', async (chat) => {
  expect(await found({ telegram_token: token, telegram_operator_chat: chat })).toEqual({
    recipient: { token, chat: chat.trim() },
  });
});

test.each(['0', '-', '12a', '@ab', 'https://example.com', '1 2', '-1001234567890/../x'])(
  'no chat, and what it is stays out of the reason: %j',
  async (chat) => {
    const { recipient, toMend, reason } = await found({ telegram_token: token, telegram_operator_chat: chat });
    expect(recipient).toBeUndefined();
    expect(toMend).toEqual(['telegram_operator_chat']);
    expect(reason).toBe('telegram_operator_chat must be the number of a chat');
  },
);

test('everything that is wrong is named at once, and not what it holds', async () => {
  const wrong = await found({ telegram_token: 'a-wrong-token' });
  expect(wrong.toMend).toEqual(['telegram_token', 'telegram_operator_chat']);
  expect(wrong.reason).toBe('telegram_token must be the token of a bot, and telegram_operator_chat is empty');
});

test('the group of the customers is nobody who is told', async () => {
  const { recipient, toMend } = await found({ telegram_token: token, telegram_chatid: '-1001234567890' });
  expect(recipient).toBeUndefined();
  expect(toMend).toEqual(['telegram_operator_chat']);
});
