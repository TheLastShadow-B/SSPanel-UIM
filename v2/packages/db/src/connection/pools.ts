import { DatabaseError } from './errors.ts';
import type { Link } from './link.ts';
import { checkOptions, type DatabaseOptions } from './options.ts';
import { Pool } from './pool.ts';

/** How long a server for reading that was away is asked last. */
const avoidedMs = 10_000;

/** The open connections to the server that is written to and to those that only answer questions. */
export class Pools {
  readonly #writer: Pool;
  readonly #readers: readonly Pool[];
  /** Until when each of them is asked last. */
  readonly #avoided = new Map<Pool, number>();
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

  /**
   * A connection to the server whose turn it is, or to the next one that answers, and whose turn that was. One that was
   * away a moment ago comes last: otherwise every second request would wait for a server that is silent.
   */
  async reader(turn: number, limitMs?: number): Promise<{ link: Link; turn: number }> {
    let failure = new DatabaseError('there is no server for reading');
    for (const { pool, next } of this.#inOrder(turn)) {
      try {
        const link = await pool.take(limitMs);
        this.#avoided.delete(pool);
        return { link, turn: next };
      } catch (error) {
        failure = DatabaseError.from(error);
        // one that is only busy is there
        if (failure.isAway && failure.code !== 'ENOTFREE') this.#avoided.set(pool, performance.now() + avoidedMs);
      }
    }
    throw failure;
  }

  #inOrder(turn: number): readonly { readonly pool: Pool; readonly next: number }[] {
    const first = turn % Math.max(1, this.#readers.length);
    const all = [...this.#readers.slice(first), ...this.#readers.slice(0, first)].map((pool, index) => ({
      pool,
      next: turn + index,
    }));
    const now = performance.now();
    const isAvoided = ({ pool }: { readonly pool: Pool }): boolean => (this.#avoided.get(pool) ?? 0) > now;
    return [...all.filter((one) => !isAvoided(one)), ...all.filter(isAvoided)];
  }

  /** Says how many connections had to be broken off. */
  async close(): Promise<number> {
    const cut = await Promise.all([this.#writer, ...this.#readers].map((pool) => pool.close()));
    return cut.reduce((sum, one) => sum + one, 0);
  }
}
