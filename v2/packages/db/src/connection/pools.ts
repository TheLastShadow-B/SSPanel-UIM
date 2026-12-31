import { createPool, type Pool, type PoolConnection } from 'mysql2';
import { DatabaseError } from './errors.ts';
import { checkOptions, driverOptions, setUp, type DatabaseOptions, type ServerAddress } from './options.ts';
import { send } from './send.ts';

/** The open connections to the server that is written to and to those that only answer questions. */
export class Pools {
  readonly #writer: Pool;
  readonly #readers: readonly Pool[];
  readonly #setUp: string;
  readonly #ready = new WeakSet<PoolConnection>();
  #turn = 0;

  constructor(options: DatabaseOptions) {
    checkOptions(options);
    const open = (server: ServerAddress): Pool =>
      createPool({
        ...driverOptions(options, server, options.name),
        connectionLimit: options.maxConnections ?? 10,
      });
    this.#writer = open(options.server);
    this.#readers = (options.readServers ?? []).map(open);
    this.#setUp = setUp(options);
  }

  get separate(): boolean {
    return this.#readers.length > 0;
  }

  /** Which server for reading is next. A unit of work asks once and stays with it. */
  nextTurn(): number {
    return this.#turn++;
  }

  writer(): Promise<PoolConnection> {
    return this.#acquire(this.#writer);
  }

  /** A connection to the server whose turn it is, or to the next one that answers, and whose turn that was. */
  async reader(turn: number): Promise<{ connection: PoolConnection; turn: number }> {
    let failure = new DatabaseError('there is no server for reading');
    for (let next = turn; next < turn + this.#readers.length; next++) {
      const pool = this.#readers[next % this.#readers.length];
      if (!pool) break;
      try {
        return { connection: await this.#acquire(pool), turn: next };
      } catch (error) {
        failure = DatabaseError.from(error);
      }
    }
    throw failure;
  }

  async close(): Promise<void> {
    const end = (pool: Pool): Promise<void> =>
      new Promise((resolve, reject) => {
        pool.end((error) => {
          if (error) reject(DatabaseError.from(error));
          else resolve();
        });
      });
    await Promise.all([this.#writer, ...this.#readers].map(end));
  }

  async #acquire(pool: Pool): Promise<PoolConnection> {
    const connection = await new Promise<PoolConnection>((resolve, reject) => {
      pool.getConnection((error, given) => {
        if (error) reject(DatabaseError.from(error));
        else resolve(given);
      });
    });
    if (!this.#ready.has(connection)) {
      try {
        await send(connection, this.#setUp);
      } catch (error) {
        connection.destroy();
        throw error;
      }
      this.#ready.add(connection);
    }
    return connection;
  }
}
