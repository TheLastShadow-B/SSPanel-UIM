import { createHash } from 'node:crypto';
import { transaction } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { expect, test } from 'vitest';
import { testApp, testRedis } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';
import { secondsBetweenRounds } from './probe-settings.ts';

const { database } = await testDatabase();
const db = database.unit();
const { app } = testApp({ features: [nodeApi], redis: await testRedis(), database });
const key = encodeURIComponent('the node key of the tests');
const ask = async (id: string): Promise<string> => {
  const url = `/mod_mu/nodes/${id}/tcp-probe?key=${key}`;
  const answer = await app.request(url, { headers: { host: 'panel.example.com' } });
  expect(answer.status).toBe(200);
  expect(Object.fromEntries(answer.headers)).toEqual({
    'content-type': 'application/json',
    'cache-control': 'no-store',
  });
  return answer.text();
};

test('a round takes whole minutes, and more of them with every six addresses', () => {
  // 22 seconds for each six, and 15 besides
  expect([0, 1, 6, 12, 13, 18, 19, 30, 31, 60].map(secondsBetweenRounds)).toEqual([
    60, 60, 60, 60, 120, 120, 120, 180, 180, 240,
  ]);
});

test('a node measures the addresses of its group; one that is hidden or unknown measures nothing', async () => {
  await db
    .insertInto('node')
    .values([
      { id: 1n, name: 'one', password: '1' },
      { id: 2n, name: 'two', password: '2', type: 0 },
      { id: 3n, name: 'three', password: '3' },
      { id: 4n, name: 'four', password: '4', type: 2 },
    ])
    .execute();
  await db.insertInto('tcp_probe').values({ node_id: 1, enabled: 1, threshold_ms: 90, group_id: 2 }).execute();
  const target = { carrier: 'telecom', label: 'a/b', ip: '192.0.2.1' };
  await db
    .insertInto('tcp_probe_target')
    .values([
      { ...target, id: 8, port: 443, group_id: 2 },
      { ...target, id: 5, port: 80, group_id: 2 },
      { ...target, id: 6, port: 81, group_id: 1 },
    ])
    .execute();

  const settings = (more: string): string =>
    `${more},"interval_seconds":60,"timeout_ms":2000,"attempts":10,"targets":[`;
  const one = (id: number, port: number): string =>
    `{"id":${id},"carrier":"telecom","label":"a\\/b","ip":"192.0.2.1","port":${port}}`;
  const whole = (text: string): string => {
    const hash = createHash('sha256').update(`{${text}]}`).digest('hex');
    return `{"ret":1,"data":{${text}],"config_hash":"${hash}"}}`;
  };
  expect(await ask('1')).toBe(whole(`${settings('"enabled":true,"threshold_ms":90')}${one(5, 80)},${one(8, 443)}`));
  expect(await ask('001')).toBe(await ask('1'));
  // nobody has set this one up
  expect(await ask('3')).toBe(whole(`${settings('"enabled":false,"threshold_ms":250')}${one(6, 81)}`));
  // it does not wait for a report that is being booked
  await transaction(database.unit(), async (trx) => {
    await trx.selectFrom('tcp_probe').select('node_id').forUpdate().execute();
    expect(await ask('1')).toContain('"enabled":true');
  });
  for (const id of ['2', '4', '9', '99999999999999999999']) {
    expect([id, await ask(id)]).toEqual([id, '{"ret":1,"data":{"enabled":false}}']);
  }
});
