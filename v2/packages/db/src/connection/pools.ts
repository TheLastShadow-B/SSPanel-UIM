import { DatabaseError } from './errors.ts';
import type { Link } from './link.ts';
import { checkOptions, type DatabaseOptions } from './options.ts';
import { Pool } from './pool.ts';

/** The open connections to the server that is written to and to those that only answer questions. */
export class Pools {
  readonly #writer: Pool;
  readonly #readers: readonly Pool[];
  #turn = 0;

  constructor(options: DatabaseOptions) {
    checkOptions(options);
    this.#writer = new Pool(options, options.server);
    this.#readers = (options.readServers ?? []).map((server) => new Pool(options, server));
  }

  get separate(): boolean {
    return this.#readers.length > 0;
  }

  /** Which server for reading is next. A unit of work asks once and stays with it. */
  nextTurn(): number {
    return this.#turn++;
  }

  writer(limitMs?: number): Promise<Link> {
    return this.#writer.take(limitMs);
  }

  /** A connection to the server whose turn it is, or to the next one that answers, and whose turn that was. */
  async reader(turn: number, limitMs?: number): Promise<{ link: Link; turn: number }> {
    let failure = new DatabaseError('there is no server for reading');
    for (let next = turn; next < turn + this.#readers.length; next++) {
      const pool = this.#readers[next % this.#readers.length];
      if (!pool) break;
      try {
        return { link: await pool.take(limitMs), turn: next };
      } catch (error) {
        failure = DatabaseError.from(error);
      }
    }
    throw failure;
  }

  /** Says how many connections had to be broken off. */
  async close(): Promise<number> {
    const cut = await Promise.all([this.#writer, ...this.#readers].map((pool) => pool.close()));
    return cut.reduce((sum, one) => sum + one, 0);
  }
}
