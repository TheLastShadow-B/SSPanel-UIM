import { createConnection, type Connection } from 'mysql2';
import { checkOptions, driverOptions, setUp, type DatabaseOptions } from './options.ts';
import { send } from './send.ts';

export type Row = Readonly<Record<string, string | number | null>>;

export interface Change {
  readonly affected: number;
  /** How many remarks the server made about the statement. They are read with SHOW WARNINGS. */
  readonly warnings: number;
}

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null;
const numberOf = (report: unknown, key: string): number =>
  isRow(report) && Object.hasOwn(report, key) ? Number(report[key]) : 0;

/** Quotes a name, for a statement. */
export const quoteName = (name: string): string => `\`${name.replaceAll('`', '``')}\``;

/** The rules for values that MariaDB has by default, spelled out, so that a statement of ours means the same everywhere. */
export const usualMode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

/** One connection of its own, for work on the structure of a database. Features use `openDatabase`. */
export class Session {
  readonly #connection: Connection;

  private constructor(connection: Connection) {
    this.#connection = connection;
    // a failure is reported by the statement that meets it; without a listener it would end the program
    connection.on('error', () => undefined);
  }

  /** Without `inside` no database is chosen. `scripts` lets one call hold several statements. */
  static async open(
    options: DatabaseOptions,
    { inside = true, scripts = false }: { readonly inside?: boolean; readonly scripts?: boolean } = {},
  ): Promise<Session> {
    checkOptions(options);
    const session = new Session(
      createConnection({
        ...driverOptions(options, options.server, inside ? options.name : undefined),
        multipleStatements: scripts,
      }),
    );
    try {
      await session.run(setUp(options));
    } catch (error) {
      session.abandon();
      throw error;
    }
    return session;
  }

  async rows(sql: string, values: readonly unknown[] = []): Promise<readonly Row[]> {
    const answer = await send(this.#connection, sql, values);
    return Array.isArray(answer) ? answer.filter(isRow) : [];
  }

  /** The first column of the first row. */
  async value(sql: string, values: readonly unknown[] = []): Promise<string | number | null | undefined> {
    const [row] = await this.rows(sql, values);
    return row && Object.values(row)[0];
  }

  async run(sql: string, values: readonly unknown[] = []): Promise<Change> {
    const report = await send(this.#connection, sql, values);
    return { affected: numberOf(report, 'affectedRows'), warnings: numberOf(report, 'warningStatus') };
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.#connection.end(() => {
        resolve();
      });
    });
  }

  /** Ends the connection without waiting for anything. */
  abandon(): void {
    this.#connection.destroy();
  }
}

/** Opens a session, hands it to `work`, and closes it whatever happens. */
export async function inSession<T>(
  options: DatabaseOptions,
  work: (session: Session) => Promise<T>,
  how: Parameters<typeof Session.open>[1] = {},
): Promise<T> {
  const session = await Session.open(options, how);
  try {
    return await work(session);
  } finally {
    await session.close();
  }
}
