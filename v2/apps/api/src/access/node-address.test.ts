import { fixedClock } from '@panel/core';
import { openDatabase, type Database } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { watched, whileLocked } from '../testing/database.ts';
import { testConfig } from '../testing/harness.ts';
import { NodeAddresses } from './node-address.ts';

const { database, options } = await testDatabase();
/** One that nobody answers for. */
const nowhere = openDatabase(testConfig().database);
afterAll(() => nowhere.close());

const add = (ipv4: string, ipv6: string) =>
  database.unit().insertInto('node').values({ ipv4, ipv6, password: ipv4 }).execute();
beforeEach(async () => {
  await database.unit().deleteFrom('node').execute();
  await add('192.0.2.1', '2001:0DB8:1:0::0001');
});

/** The list with a time that only the test moves, which also tells how often it was read, and can lose its database. */
function lab() {
  const realTime = fixedClock(new Date('2027-01-01T00:00:00Z'));
  let reads = 0;
  let isAway = false;
  const seen = watched(database, {
    sent: () => {
      reads++;
    },
  });
  const changing: Database = { ...database, unit: (how) => (isAway ? nowhere : seen).unit(how) };
  const nodes = new NodeAddresses(changing, realTime);
  return {
    nodes,
    realTime,
    reads: () => reads,
    away: (is: boolean) => {
      isAway = is;
    },
  };
}

/** Waits until something is so, for what happens behind an answer that was given already. */
async function until(isSo: () => Promise<boolean>): Promise<void> {
  while (!(await isSo())) await new Promise((resolve) => void setTimeout(resolve, 10));
}

test('both addresses of a node are known, however they are written in the table, and no others', async () => {
  const { nodes } = lab();
  // an IPv4 address in the clothes of the other kind, as a node with one address can have it
  await add('192.0.2.5', '::ffff:192.0.2.2');
  const asked = ['192.0.2.1', '2001:db8:1::1', '192.0.2.5', '192.0.2.2', '192.0.2.3', '2001:db8:1::2', ''];
  expect(await Promise.all(asked.map((address) => nodes.has(address)))).toEqual([
    true,
    true,
    true,
    true,
    false,
    false,
    false,
  ]);
});

test('the first questions wait for the database, and one look at it is enough for all of them', async () => {
  const { nodes, reads } = lab();
  await whileLocked(options, 'node', async ({ waiting, end }) => {
    const answers: boolean[] = [];
    const asked = ['192.0.2.1', '192.0.2.9'].map(async (address) => {
      answers.push(await nodes.has(address));
    });
    await until(async () => (await waiting()) > 0);
    expect(answers).toEqual([]);
    await end();
    await Promise.all(asked);
    expect(answers).toEqual([true, false]);
  });
  expect(reads()).toBe(1);
});

test('the table is looked at again after ten seconds, and not for every question', async () => {
  const { nodes, realTime, reads } = lab();
  expect(await nodes.has('192.0.2.2')).toBe(false);
  await add('192.0.2.2', '2001:db8:2::2');
  realTime.advance(9999);
  for (let i = 0; i < 3; i++) expect(await nodes.has('192.0.2.2')).toBe(false);
  expect(reads()).toBe(1);
  realTime.advance(1);
  await until(() => nodes.has('192.0.2.2'));
  expect(reads()).toBe(2);
});

test('nobody waits while it is looked at again: the old list answers meanwhile', async () => {
  const { nodes, realTime } = lab();
  expect(await nodes.has('192.0.2.1')).toBe(true);
  await database.unit().deleteFrom('node').execute();
  realTime.advance(10_000);
  await whileLocked(options, 'node', async ({ waiting }) => {
    const answer = nodes.has('192.0.2.1');
    await until(async () => (await waiting()) > 0);
    // the table is still locked, so nothing but the old list can have answered
    expect(await Promise.race([answer, new Promise((resolve) => void setTimeout(resolve, 500, 'waits'))])).toBe(true);
  });
  await until(async () => !(await nodes.has('192.0.2.1')));
});

test('without the database nobody is a node at first, and later the old list goes on', async () => {
  const { nodes, realTime, away } = lab();
  away(true);
  expect(await nodes.has('192.0.2.1')).toBe(false);
  away(false);
  realTime.advance(10_000);
  await until(() => nodes.has('192.0.2.1'));
  away(true);
  realTime.advance(10_000);
  for (let i = 0; i < 3; i++) {
    expect([await nodes.has('192.0.2.1'), await nodes.has('192.0.2.9')]).toEqual([true, false]);
    await new Promise((resolve) => void setTimeout(resolve, 50));
  }
});
