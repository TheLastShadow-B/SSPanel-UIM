import type { ConnectionOptions } from 'mysql2';

export type ServerAddress = { readonly socket: string } | { readonly host: string; readonly port: number };

/** How to reach a database. The `database` part of the server's configuration has this form. */
export interface DatabaseOptions {
  /** The server that is written to. */
  readonly server: ServerAddress;
  /** Servers that only answer questions. Empty: the one above does everything. */
  readonly readServers?: readonly ServerAddress[];
  readonly name: string;
  readonly user: string;
  readonly password: string;
  readonly charset?: string;
  readonly collation?: string;
  readonly tablePrefix?: string;
  /** How many connections to each server may be open at one time. */
  readonly maxConnections?: number;
}

/** What is wrong with the options, if anything. */
function fault({ charset = 'utf8mb4', collation = '', tablePrefix = '' }: DatabaseOptions): string | undefined {
  // the driver puts the values into the statement by itself, which is only safe in a character set it can write
  if (!/^utf8(mb[34])?$/.test(charset))
    return 'the character set of the database connection must be utf8mb4 or utf8mb3';
  if (!/^\w*$/.test(collation)) return 'the collation of the database connection must be the name of a collation';
  if (tablePrefix !== '') return 'a table prefix is not supported: the old panel never built a database with one';
  return undefined;
}

export function checkOptions(options: DatabaseOptions): void {
  const wrong = fault(options);
  if (wrong !== undefined) throw new Error(wrong);
}

/**
 * What the driver is told, so that a connection means the same as one of the old panel, and values arrive
 * exact: decimals, 64-bit integers and dates as text.
 */
export const driverOptions = (
  { user, password }: Pick<DatabaseOptions, 'user' | 'password'>,
  server: ServerAddress,
  database: string | undefined,
): ConnectionOptions => ({
  ...('socket' in server ? { socketPath: server.socket } : { host: server.host, port: server.port }),
  user,
  password,
  ...(database !== undefined && { database }),
  charset: 'utf8mb4',
  supportBigNumbers: true,
  bigNumberStrings: true,
  dateStrings: true,
  jsonStrings: true,
  flags: [
    // the number of rows an UPDATE reports is the number it changed, not the number it found
    '-FOUND_ROWS',
    // it would change sql_mode
    '-IGNORE_SPACE',
    // the server cannot ask for a file of this machine
    '-LOCAL_FILES',
  ],
});

/** The first statement of every connection. Like the old panel, it leaves the server's sql_mode and time zone alone. */
export const setUp = ({ charset = 'utf8mb4', collation = 'utf8mb4_unicode_ci' }: DatabaseOptions): string =>
  `SET NAMES '${charset}'${collation === '' ? '' : ` COLLATE '${collation}'`}`;
