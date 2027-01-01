import { DatabaseError } from './errors.ts';
import { Line } from './line.ts';
import { Link } from './link.ts';
import { connectLimit, type DatabaseOptions, type ServerAddress } from './options.ts';
import { isInSecondLine } from './second-line.ts';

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
  readonly #most: number;
  /** All of them, also those that are being opened. */
  readonly #links = new Set<Link>();
  readonly #idle: Link[] = [];
  /** Those who wait for one. While there are any, none is idle. */
  readonly #waiting = new Line<Link>();
  /** Those of the second line who may not even wait for one yet. */
  readonly #second = new Line<undefined>();
  /** How many of the second line have a connection, or wait for one among all others. */
  #admitted = 0;
  /** The connections that they have. */
  readonly #lent = new Set<Link>();
  /** Resolved when the last one has come back after `close`. */
  #allBack: PromiseWithResolvers<undefined> | undefined;

  constructor(options: DatabaseOptions, server: ServerAddress) {
    this.#options = options;
    this.#server = server;
    this.#most = options.maxConnections ?? 10;
  }

  /** A connection that is ready for a question. The limit is for waiting and for opening one together. */
  async take(limitMs = connectLimit(this.#options)): Promise<Link> {
    const start = performance.now();
    const left = (): number => Math.max(1, limitMs - (performance.now() - start));
    const isSecond = isInSecondLine();
    if (this.#allBack) throw closedAlready();
    if (isSecond) await this.#admit(limitMs);
    const link = await this.#find(left).catch((error: unknown) => {
      if (isSecond) this.#leave();
      throw error;
    });
    if (isSecond) this.#lent.add(link);
    try {
      await link.prepare(left());
    } catch (error) {
      link.release();
      throw error;
    }
    return link;
  }

  /** Closes everything, and says how many connections had to be broken off in the middle of a question. */
  async close(): Promise<number> {
    this.#allBack ??= Promise.withResolvers<undefined>();
    this.#waiting.refuseAll(closedAlready());
    this.#second.refuseAll(closedAlready());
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

  /** Lets so many of the second line through that the other half stays free for everybody else. */
  async #admit(limitMs: number): Promise<void> {
    if (this.#admitted < Math.max(1, Math.floor(this.#most / 2))) this.#admitted++;
    // whoever leaves hands over the place, so the number stays the same
    else await this.#second.wait(limitMs);
  }

  #leave(): void {
    if (!this.#second.serve(undefined)) this.#admitted--;
  }

  async #find(left: () => number): Promise<Link> {
    // it may have been closed since somebody was let through
    if (this.#allBack) throw closedAlready();
    return this.#takeIdle() ?? this.#open() ?? (await this.#waiting.wait(left()));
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
    if (this.#links.size >= this.#most) return undefined;
    const link = new Link(this.#options, this.#server, (one) => {
      this.#takeBack(one);
    });
    this.#links.add(link);
    return link;
  }

  #takeBack(link: Link): void {
    if (this.#lent.delete(link)) this.#leave();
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
    const free = link.isOpen ? link : this.#waiting.isEmpty ? undefined : this.#open();
    if (free && !this.#waiting.serve(free)) this.#idle.push(free);
  }
}
