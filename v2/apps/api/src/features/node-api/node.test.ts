import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { done } from './answer.ts';
import { forNode, int64 } from './node.ts';

const { database } = await testDatabase();
await database.unit().insertInto('node').values({ id: 1n, name: 'one', password: '1' }).execute();

/** What a node hears when the database gives its row with something else in it. */
const answerFor = async (more: object): Promise<unknown> => {
  const db = database.unit().withPlugin({
    transformQuery: ({ node }) => node,
    transformResult: ({ result }) =>
      Promise.resolve({ ...result, rows: result.rows.map((row) => ({ ...row, ...more })) }),
  });
  return (await forNode(db, '1', ({ traffic_rate: rate }) => done(rate))).body;
};

test.each(['0', '1', '1.00', '10.50', '123.25'])('a node may have the rate %s', async (rate) => {
  expect(await answerFor({ traffic_rate: rate })).toBe(`{"ret":1,"msg":"${rate}"}`);
});

test.each(['', '-1.00', '1.', '.5', '1.5x', '1,5', '1e3', 'NaN'])(
  '%j is no rate, and nothing is billed by it',
  async (rate) => {
    await expect(answerFor({ traffic_rate: rate })).rejects.toThrow('traffic_rate');
  },
);

test('a whole number of the database is digits and nothing else', () => {
  expect(['0', '18446744073709551615'].map((text) => int64.parse(text))).toEqual([0n, 18446744073709551615n]);
  for (const text of ['', '-1', '1.0', '1x', ' 1', '0x10', '184467440737095516150']) {
    expect([text, int64.safeParse(text).success]).toEqual([text, false]);
  }
});
