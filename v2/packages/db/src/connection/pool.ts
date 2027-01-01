import { DatabaseError } from './errors.ts';
import { Link } from './link.ts';
import { connectLimit, type DatabaseOptions, type ServerAddress } from './options.ts';

/** How long `close` waits for the questions that are still running. Those who asked them are gone already. */
const farewellMs = 1000;

const closedAlready = (): DatabaseError => new DatabaseError('the connections are closed');

/**
 * The connections to one server. The driver has a pool too, but whoever waits there waits without end, connections are
 * opened for those who gave up long ago, and it cannot be closed while a server is silent.
 */
export class Pool {
  readonly #options: DatabaseOptions;
  readonly #server: ServerAddress;
  /** All of them, also those that are being opened. */
  readonly #links = new Set<Link>();
  readonly #idle: Link[] = [];
  /** Those who wait for one, in the order in which they came. While there are any, none is idle. */
  readonly #waiting = new Set<PromiseWithResolvers<Link>>();
  /** Resolved when the last one has come back after `close`. */
  #allBack: PromiseWithResolvers<undefined> | undefined;

  constructor(options: DatabaseOptions, server: ServerAddress) {
    this.#options = options;
    this.#server = server;
  }

  /** A connection that is ready for a question. The limit is for waiting and for opening one together. */
  async take(limitMs = connectLimit(this.#options)): Promise<Link> {
    if (this.#allBack) throw closedAlready();
    const start = performance.now();
    const link = this.#takeIdle() ?? this.#open() ?? (await this.#wait(limitMs));
    try {
      await link.prepare(Math.max(1, limitMs - (performance.now() - start)));
    } catch (error) {
      link.release();
      throw error;
    }
    return link;
  }

  /** Closes everything, and says how many connections had to be broken off in the middle of a question. */
  async close(): Promise<number> {
    this.#allBack ??= Promise.withResolvers<undefined>();
    for (const one of this.#waiting) one.reject(closedAlready());
    this.#waiting.clear();
    for (const link of this.#idle.splice(0)) {
      link.close();
      this.#links.delete(link);
    }
    if (this.#links.size === 0) return 0;
    const timer = setTimeout(this.#allBack.resolve, farewellMs, undefined);
    await this.#allBack.promise;
    clearTimeout(timer);
    for (const link of this.#links) link.breakOff();
    return this.#links.size;
  }

  #takeIdle(): Link | undefined {
    for (let link = this.#idle.pop(); link; link = this.#idle.pop()) {
      if (link.isOpen) return link;
      // the server has closed it meanwhile
      this.#links.delete(link);
    }
    return undefined;
  }

  #open(): Link | undefined {
    if (this.#links.size >= (this.#options.maxConnections ?? 10)) return undefined;
    const link = new Link(this.#options, this.#server, (one) => {
      this.#takeBack(one);
    });
    this.#links.add(link);
    return link;
  }

  async #wait(limitMs: number): Promise<Link> {
    const turn = Promise.withResolvers<Link>();
    this.#waiting.add(turn);
    const timer = setTimeout(() => {
      this.#waiting.delete(turn);
      turn.reject(new DatabaseError('ENOTFREE'));
    }, limitMs);
    try {
      return await turn.promise;
    } catch (error) {
      // made here once more, so that its stack shows who waited
      throw error instanceof DatabaseError ? new DatabaseError(error.code) : error;
    } finally {
      clearTimeout(timer);
    }
  }

  #takeBack(link: Link): void {
    if (!link.isOpen) this.#links.delete(link);
    // what made one of them silent has seldom spared the others, and to open new ones takes a few milliseconds
    if (link.isSilent) {
      for (const idle of this.#idle.splice(0)) {
        idle.breakOff();
        this.#links.delete(idle);
      }
    }
    if (this.#allBack) {
      link.close();
      this.#links.delete(link);
      if (this.#links.size === 0) this.#allBack.resolve(undefined);
      return;
    }
    const [next] = this.#waiting;
    const free = link.isOpen ? link : next && this.#open();
    if (!free) return;
    if (next) {
      this.#waiting.delete(next);
      next.resolve(free);
    } else {
      this.#idle.push(free);
    }
  }
}
