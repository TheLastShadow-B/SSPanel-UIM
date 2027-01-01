import { testDatabase } from '@panel/db/testing';
import { beforeAll, beforeEach, expect } from 'vitest';
import { watched } from '../../testing/database.ts';
import { testApp, testConfig } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

export const customers = 5000;
export const nodes = 60;

interface Watching {
  /** Told about each statement at the moment when it is sent. */
  note?: ((what: string) => void) | undefined;
  /** What has to happen before the database's answer to a statement is given out. */
  hold?: ((what: string) => Promise<void> | void) | undefined;
}

/** For the tests of what the list of customers costs: many customers, many nodes, and a program that they ask. */
export async function costBench() {
  const { database } = await testDatabase();
  const db = database.unit();

  /** The statements that were sent. */
  const sent: string[] = [];
  const watching: Watching = {};
  const panel = testApp({
    features: [nodeApi],
    config: testConfig({ PANEL_NODE_KEY: 'the-node-key-of-the-tests' }),
    database: watched(database, {
      sent: (what) => {
        sent.push(what);
        watching.note?.(what);
      },
      answered: (what) => watching.hold?.(what),
    }),
  });
  const now = panel.clock.now().getTime() / 1000;

  async function ask(id: number): Promise<string> {
    const response = await panel.app.request(`/mod_mu/users?key=the-node-key-of-the-tests&node_id=${id}`, {
      headers: { host: 'panel.example.com' },
    });
    expect(response.status).toBe(200);
    return response.text();
  }
  const askTogether = (count: number): Promise<string[]> =>
    Promise.all(Array.from({ length: count }, (_, index) => ask(index + 1)));

  beforeAll(async () => {
    // these need Redis, and are not what this is about
    await db.updateTable('config').set({ value: '0' }).where('item', '=', 'enable_rate_limit').execute();
    await db.deleteFrom('node').execute();
    await db.deleteFrom('user').execute();
    await db
      .insertInto('node')
      .values(
        Array.from({ length: nodes }, (_, index) => ({
          id: BigInt(index + 1),
          name: `n${index}`,
          password: `n${index}`,
          sort: [1, 2, 11, 14, 15][index % 5] ?? 0,
          // each has a class of its own, so that none of them can share the whole list with another
          node_class: index,
        })),
      )
      .execute();
    for (let from = 1; from <= customers; from += 1000) {
      const ids = Array.from({ length: 1000 }, (_, index) => from + index);
      await db
        .insertInto('user')
        .values(
          ids.map((id) => ({
            id: BigInt(id),
            email: `${id}@example.com`,
            pass: 'p',
            passwd: `passwd-${id}`,
            uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
            api_token: `token-${id}`,
            port: 10_000 + id,
            class: nodes,
            class_expire: '2099-01-01 00:00:00',
            transfer_enable: 100_000_000_000n,
            u: BigInt(id) * 1_000_000n,
            node_iplimit: id % 3,
          })),
        )
        .execute();
      await db
        .insertInto('online_log')
        .values(
          [0, 1].flatMap((which) =>
            ids.map((id) => ({
              user_id: BigInt(id),
              ip: which === 0 ? `239.${id % 200}.${id % 250}.1` : `3fff:${id.toString(16)}::1`,
              node_id: 1,
              first_time: 1,
              last_time: now - 30,
            })),
          ),
        )
        .execute();
    }
    // opens all connections
    await askTogether(12);
  });
  beforeEach(() => {
    sent.length = 0;
  });

  return { ask, askTogether, sent, watching };
}
