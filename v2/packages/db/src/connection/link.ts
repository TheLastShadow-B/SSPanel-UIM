import { connect, type Socket } from 'node:net';
import { createConnection, type Connection } from 'mysql2';
import { DatabaseError } from './errors.ts';
import {
  answerLimit,
  driverOptions,
  serverLimits,
  setUp,
  type DatabaseOptions,
  type ServerAddress,
} from './options.ts';
import { checkValues, inTime, send } from './send.ts';

/** How long nothing has to pass on a connection before the system asks whether the other end is there. */
const quietMs = 10_000;

/**
 * One connection to a server, on which no question waits without end. One whose question ran out of time is broken off
 * and never used again: its answer can still come, and a transaction on it is in a state that nobody knows.
 */
export class Link {
  readonly #socket: Socket;
  readonly #connection: Connection;
  readonly #options: DatabaseOptions;
  readonly #giveBack: (link: Link) => void;
  readonly #hasPort: boolean;
  #isSetUp = false;
  #isSilent = false;

  constructor(options: DatabaseOptions, server: ServerAddress, giveBack: (link: Link) => void) {
    this.#options = options;
    this.#giveBack = giveBack;
    this.#hasPort = 'host' in server;
    // made here, because the driver keeps its own to itself and only half closes it
    this.#socket = connect({
      ...('socket' in server ? { path: server.socket } : { host: server.host, port: server.port }),
      noDelay: true,
      keepAlive: true,
      keepAliveInitialDelay: quietMs,
    });
    this.#connection = createConnection({
      ...driverOptions(options, server, options.name),
      stream: this.#socket,
      // `prepare` has a limit for everything up to the first question
      connectTimeout: 0,
    });
    // a failure is reported by the question that meets it; without a listener it would end the program
    this.#connection.on('error', () => undefined);
  }

  /** Whether it can take a question. */
  get isOpen(): boolean {
    const { destroyed, readableEnded, writableEnded } = this.#socket;
    return !destroyed && !readableEnded && !writableEnded;
  }

  /** Whether it was broken off because the server said nothing. */
  get isSilent(): boolean {
    return this.#isSilent;
  }

  /** Has to be done once before the first question. Later it does nothing. */
  async prepare(limitMs: number): Promise<void> {
    if (this.#isSetUp) return;
    try {
      await this.ask(`${setUp(this.#options)}, ${serverLimits(this.#options)}`, [], limitMs);
      this.#isSetUp = true;
    } catch (error) {
      this.breakOff();
      throw error;
    }
  }

  async ask(sql: string, values: readonly unknown[] = [], limitMs = answerLimit(this.#options)): Promise<unknown> {
    if (!this.isOpen) throw new DatabaseError('PROTOCOL_CONNECTION_LOST');
    try {
      return await send(this.#connection, sql, values, limitMs);
    } catch (error) {
      this.#judge(error);
      throw error;
    }
  }

  /** The rows of an answer one after the other. The limit is for each of them, not for what is done with it. */
  async *stream(sql: string, values: readonly unknown[]): AsyncGenerator<unknown, undefined> {
    checkValues(values);
    if (!this.isOpen) throw new DatabaseError('PROTOCOL_CONNECTION_LOST');
    const stream = this.#connection.query(sql, [...values]).stream();
    const rows: AsyncIterator<unknown> = stream[Symbol.asyncIterator]();
    try {
      for (;;) {
        const next = await inTime(rows.next(), answerLimit(this.#options));
        if (next.done === true) return;
        yield next.value;
      }
    } catch (error) {
      const failure = DatabaseError.from(error);
      this.#judge(failure);
      throw failure;
    } finally {
      stream.destroy();
    }
  }

  /** Whoever took it from the pool has no more use for it. */
  release(): void {
    this.#giveBack(this);
  }

  /** Says goodbye, and waits for no answer to that. */
  close(): void {
    if (!this.isOpen) return;
    this.#connection.end();
    this.#socket.destroySoon();
  }

  /**
   * Ends it at once. What has not reached the server yet is taken back: when a connection is only closed, the system
   * goes on trying to deliver it for minutes, and a change could take effect long after somebody was told that it failed.
   */
  breakOff(): void {
    if (this.#hasPort && !this.#socket.connecting && !this.#socket.destroyed) this.#socket.resetAndDestroy();
    else this.#socket.destroy();
  }

  #judge(error: unknown): void {
    if (!(error instanceof DatabaseError) || !error.isTimeout) return;
    this.#isSilent = error.number === undefined;
    this.breakOff();
  }
}
