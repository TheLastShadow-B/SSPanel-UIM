import { testDatabase } from '@panel/db/testing';
import { describe, expect, test } from 'vitest';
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

test.each(['-1001234567890', '123456789', ' -1001234567890 '])('a chat: %j', async (chat) => {
  expect(await found({ telegram_token: token, telegram_operator_chat: chat })).toEqual({
    recipient: { token, chat: chat.trim() },
  });
});

test.each(['0', '-', '12a', '@ab', '@operators_of_it', 'https://example.com', '1 2', '-1001234567890/../x'])(
  'no chat, and what it is stays out of the reason: %j',
  async (chat) => {
    const { recipient, toMend, reason } = await found({ telegram_token: token, telegram_operator_chat: chat });
    expect(recipient).toBeUndefined();
    expect(toMend).toEqual(['telegram_operator_chat']);
    expect(reason).toBe(
      'telegram_operator_chat must be the number of a chat, and not its name; docs/health.md says how to find it',
    );
  },
);

test('everything that is wrong is named at once, and not what it holds', async () => {
  const wrong = await found({ telegram_token: 'a-wrong-token' });
  expect(wrong.toMend).toEqual(['telegram_token', 'telegram_operator_chat']);
  expect(wrong.reason).toBe('telegram_token must be the token of a bot, and telegram_operator_chat is empty');
});

describe('the group of the customers is never told', () => {
  const group = '-1001234567890';

  test('it does not take the place of a chat that is missing', async () => {
    const { recipient, toMend } = await found({ telegram_token: token, telegram_chatid: group });
    expect(recipient).toBeUndefined();
    expect(toMend).toEqual(['telegram_operator_chat']);
  });

  test.each([group, ` ${group} `, '-01001234567890'])(
    'the chat of the operators must be another one: %j',
    async (same) => {
      const settings = { telegram_token: token, telegram_operator_chat: group, telegram_chatid: same };
      const { recipient, toMend, reason } = await found(settings);
      expect(recipient).toBeUndefined();
      expect(toMend).toEqual(['telegram_operator_chat']);
      expect(reason).toBe('telegram_operator_chat is the group of the customers in telegram_chatid');
    },
  );

  test('a name there could be the same chat, and nobody can tell', async () => {
    const settings = { telegram_token: token, telegram_operator_chat: group, telegram_chatid: '@our_customers' };
    const { recipient, toMend, reason } = await found(settings);
    expect(recipient).toBeUndefined();
    expect(toMend).toEqual(['telegram_chatid']);
    expect(reason).not.toContain('our_customers');
  });

  test('both are named when the operators have no chat either', async () => {
    const { toMend, reason } = await found({ telegram_token: token, telegram_chatid: 'https://example.com/group' });
    expect(toMend).toEqual(['telegram_operator_chat', 'telegram_chatid']);
    expect(reason).not.toContain('example.com');
  });

  test.each(['', '0', '-1009999999999'])('no group, or another one, is fine: %j', async (other) => {
    const settings = { telegram_token: token, telegram_operator_chat: group, telegram_chatid: other };
    expect((await found(settings)).recipient).toEqual({ token, chat: group });
  });
});
