import { setTimeout } from 'node:timers/promises';
import { openDatabase, sql, transaction, type Database, type Unit } from '@panel/db';
import { testDatabase } from '@panel/db/testing';
import { afterAll, expect } from 'vitest';
import { testApp, testRedis, type TestApp } from '../../testing/harness.ts';
import { nodeApi } from './index.ts';

/** The clock of the tests stands at 20:00 in Shanghai on 31 January 2026. */
export const today = '2026-01-31';
export const now = Date.parse('2026-01-31T12:00:00Z') / 1000;
/** A day in the log of the hours with so many bytes in this hour. */
export const at20 = (bytes: number): string => `[${'0,'.repeat(20)}${bytes},0,0,0]`;

/** How a node hears that its report was taken. */
export const ok = '200 {"ret":1,"msg":"ok"}';

export interface SendOptions {
  readonly node?: number;
  /** Aborted when the node hangs up. */
  readonly signal?: AbortSignal;
}

export interface Held {
  readonly trx: Unit;
  /** Resolves when so many statements like this one have been running for a tenth of a second, so they wait for a lock. */
  readonly waiting: (count: number, like: string) => Promise<readonly string[]>;
  /** Ends a connection that `waiting` found, as when the database goes away. */
  readonly end: (connection: string) => Promise<unknown>;
}

/** For the tests of reports: a database with customers and nodes, and programs that work on it. */
export async function reportBench() {
  const { database, options } = await testDatabase();
  const db = database.unit();
  const redis = await testRedis();
  // somebody else who works with the same tables
  const other = openDatabase(options);
  afterAll(() => other.close());

  return {
    db,
    database,
    options,

    /** One program. Each has a line of its own for reports, as if it ran by itself. */
    program: ({ on = database }: { readonly on?: Database } = {}): TestApp =>
      testApp({ features: [nodeApi], redis, database: on }),

    /** What a node sends to /mod_mu/users/<what>, and the answer as one line. */
    send: async (
      panel: TestApp,
      what: string,
      entries: readonly unknown[],
      { node = 1, signal }: SendOptions = {},
    ): Promise<string> => {
      const key = encodeURIComponent('the node key of the tests');
      const answer = await panel.app.request(`/mod_mu/users/${what}?key=${key}&node_id=${node}`, {
        method: 'POST',
        headers: { host: 'panel.example.com' },
        body: JSON.stringify({ data: entries }),
        ...(signal && { signal }),
      });
      return `${answer.status} ${answer.status === 200 ? await answer.text() : ''}`.trim();
    },

    /** No customers, reports or limits, the log of hours switched on, and a node for each of these rates. */
    begin: async (rates: readonly string[]): Promise<void> => {
      for (const table of ['user', 'node', 'hourly_usage', 'detect_log', 'online_log', 'node_report'] as const) {
        await db.deleteFrom(table).execute();
      }
      await db
        .insertInto('node')
        .values(rates.map((traffic_rate, at) => ({ id: BigInt(at + 1), name: 'n', password: `${at}`, traffic_rate })))
        .execute();
      await db.deleteFrom('config').where('item', 'in', ['traffic_log', 'enable_rate_limit']).execute();
      await db
        .insertInto('config')
        .values([
          { item: 'traffic_log', value: '1', type: 'bool' },
          { item: 'enable_rate_limit', value: '0', type: 'bool' },
        ])
        .execute();
    },

    /** Each customer: id, u, d, total, today. Whoever used something did it at the time of the tests. */
    booked: async (): Promise<string[]> =>
      (
        await db
          .selectFrom('user')
          .select(['id', 'u', 'd', 'transfer_total', 'transfer_today', 'last_use_time'])
          .orderBy('id')
          .execute()
      ).map((row) => {
        expect(row.last_use_time).toBe(row.transfer_total === '0' ? 0 : now);
        return [row.id, row.u, row.d, row.transfer_total, row.transfer_today].join(' ');
      }),

    /** Each node: its total, and its customers online. */
    nodes: async (): Promise<string[]> =>
      (await db.selectFrom('node').select(['node_bandwidth', 'online_user']).orderBy('id').execute()).map(
        (row) => `${row.node_bandwidth} ${row.online_user}`,
      ),

    /** The log of the hours. */
    hours: (): Promise<{ user_id: string; date: string; usage: string }[]> =>
      db.selectFrom('hourly_usage').select(['user_id', 'date', 'usage']).orderBy('id').execute(),

    /** Customers with the ids from 1 on. */
    people: async (count: number, more: object = {}): Promise<void> => {
      await db
        .insertInto('user')
        .values(
          Array.from({ length: count }, (_, at) => ({
            id: BigInt(at + 1),
            email: `${at + 1}@example.com`,
            pass: 'p',
            method: 'm',
            port: at + 1,
            class_expire: '2027-01-01 00:00:00',
            passwd: `passwd-${at + 1}`,
            uuid: `00000000-0000-4000-8000-${String(at + 1).padStart(12, '0')}`,
            api_token: `token-${at + 1}`,
            ...more,
          })),
        )
        .execute();
    },

    /** Does something in a transaction of somebody else, whose changes and locks end with it. */
    whileHeld: <T>(work: (held: Held) => Promise<T>): Promise<T> =>
      transaction(other.unit(), (trx) => {
        const waiting: Held['waiting'] = async (count, like) => {
          // for some 5 seconds
          for (let tries = 0; tries < 500; tries++) {
            const { rows } = await sql<{ id: string }>`
              SELECT id FROM information_schema.PROCESSLIST
              WHERE db = DATABASE() AND id <> CONNECTION_ID() AND info LIKE ${like} AND time_ms >= 100
            `.execute(trx);
            if (rows.length >= count) return rows.map(({ id }) => String(Number(id)));
            await setTimeout(10);
          }
          throw new Error(`there are not ${count} statements that wait and are like ${like}`);
        };
        return work({ trx, waiting, end: (id) => sql`KILL CONNECTION ${sql.raw(id)}`.execute(trx) });
      }),
  };
}
