import { Kysely, type Transaction } from 'kysely';
import type { Tables } from '../schema/tables.ts';
import { unitDialect } from './driver.ts';
import { DatabaseError } from './errors.ts';
import type { DatabaseOptions } from './options.ts';
import { Pools } from './pools.ts';
import { send } from './send.ts';

/** The query builder for one unit of work. Inside `transaction` it is the transaction. */
export type Unit = Kysely<Tables>;

export interface Database {
  /**
   * The query builder for one unit of work, such as one request or one job. With separate servers for
   * reading, everything after its first write reads from the server that was written to.
   *
   * `newest` reads from that server from the start. It is for what must count at once, such as whether a
   * session was ended or an account banned: a server for reading can be behind.
   */
  unit(options?: { readonly newest?: boolean }): Unit;
  /** Resolves when the server that is written to answers and, if there are any, one of those for reading. */
  ping(): Promise<void>;
  /** Closes every connection, after the statements that are running. */
  close(): Promise<void>;
}

/** Connects when the first statement is sent, so it succeeds without a server too. */
export function openDatabase(options: DatabaseOptions): Database {
  const pools = new Pools(options);
  const answers = async (acquiring: ReturnType<Pools['writer']>): Promise<void> => {
    const connection = await acquiring;
    try {
      await send(connection, 'SELECT 1');
    } finally {
      connection.release();
    }
  };
  return {
    unit: ({ newest = false } = {}) => new Kysely<Tables>({ dialect: unitDialect(pools, newest) }),
    ping: async () => {
      const reader = pools.separate ? pools.reader(pools.nextTurn()).then(({ connection }) => connection) : undefined;
      await Promise.all([answers(pools.writer()), reader && answers(reader)]);
    },
    close: () => pools.close(),
  };
}

export interface TransactionOptions {
  /**
   * How many times to start again when the database ends the transaction because of a deadlock. Only for work
   * that may run more than once: nothing in it reaches the world outside the database. Default: never.
   */
  readonly retryDeadlocks?: number;
}

/**
 * Runs `work` in a transaction: all of it takes effect, or nothing when it throws.
 *
 * To change a row that others change too, first lock it with `.forUpdate()`, then read, then decide. At this
 * level (READ COMMITTED) everything read after the lock was obtained is the newest state. At the server's
 * usual level it could be older than the lock, and MariaDB refuses the lock when it is.
 */
export async function transaction<T>(
  db: Unit,
  work: (trx: Transaction<Tables>) => Promise<T>,
  { retryDeadlocks = 0 }: TransactionOptions = {},
): Promise<T> {
  for (let left = retryDeadlocks; ; left--) {
    try {
      return await db.transaction().setIsolationLevel('read committed').execute(work);
    } catch (error) {
      if (left <= 0 || !(error instanceof DatabaseError) || error.code !== 'ER_LOCK_DEADLOCK') throw error;
    }
  }
}
