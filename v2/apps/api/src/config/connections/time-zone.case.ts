import { openDatabase } from '@panel/db';
import { beforeAll, expect, test } from 'vitest';
import { addCustomer, setSetting } from '../../features/subscription/testing.ts';
import { start } from './program.ts';
import { byHost, configOf, fillDatabase, hosts } from './servers.ts';

/*
 * The hour under which a report of traffic is booked is compared with the old panel in the recordings traffic/log-utc
 * and traffic/log-utc-other-day, and whom a node lets in at the end of a plan in mod_mu-read/users.txt: the replay
 * starts the panel with the PANEL_TIME_ZONE of the recording.
 */
const environment = { ...byHost, PANEL_DB_NAME: 'zone', PANEL_REDIS_HOST: hosts.redis };

beforeAll(async () => {
  await fillDatabase(hosts.writer, 'zone');
  const database = openDatabase(configOf(environment).database);
  // the plan ends on 30 June 2026 at 23:59:59, without a word about the zone
  await addCustomer(database.unit(), 7);
  await setSetting(database.unit(), 'subscribe_log', '0');
  await database.close();
});

test('the end of a plan in a subscription (expire=) is a time in the zone', async () => {
  const expireIn = async (zone: Readonly<Record<string, string>>): Promise<string | undefined> => {
    const { headers } = await start({ ...environment, ...zone }).ask('/sub/token-7/clash');
    return /expire=(.*)$/.exec(String(headers['subscription-userinfo']))?.[1];
  };
  const seen = await Promise.all([
    expireIn({}),
    expireIn({ PANEL_TIME_ZONE: 'UTC' }),
    // in June an hour more than in winter
    expireIn({ PANEL_TIME_ZONE: 'America/New_York' }),
  ]);
  expect(seen).toEqual(
    ['2026-06-30T23:59:59+08:00', '2026-06-30T23:59:59Z', '2026-06-30T23:59:59-04:00'].map((time) =>
      String(Date.parse(time) / 1000),
    ),
  );
});

test('a zone with an unknown name stops the start', async () => {
  const panel = start({ ...environment, PANEL_TIME_ZONE: 'Asia/Nowhere' });
  expect(await panel.ended()).toBe(1);
  expect(panel.output().trim().split('\n')).toEqual([
    'panel-api: the configuration is not valid',
    'PANEL_TIME_ZONE: must be the name of a time zone, such as Asia/Shanghai',
  ]);
});
