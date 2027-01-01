import { DatabaseError, openDatabase } from '@panel/db';
import type { Log } from '../log/log.ts';
import { ConfigError, type Config } from './config.ts';

/** For the connection, and for the answer. Nobody waits for it: the program listens meanwhile. */
const patienceMs = 5000;

const noUser = 'PANEL_DB_USER, PANEL_DB_PASSWORD: the database server does not let this user in with this password';
const noDatabase =
  'PANEL_DB_NAME: the database server has no database of this name, or PANEL_DB_USER has no right to it';
const noCollation = 'PANEL_DB_COLLATION: the database server does not have it, or not for PANEL_DB_CHARSET';

/** What a server says when the configuration is wrong, by its number. Waiting does not help, whatever else it refuses. */
const mistakes: ReadonlyMap<number | undefined, string> = new Map([
  [1045, noUser], // ER_ACCESS_DENIED_ERROR
  [1698, noUser], // ER_ACCESS_DENIED_NO_PASSWORD_ERROR
  [1130, 'PANEL_DB_HOST: the database server lets nobody in from this machine'], // ER_HOST_NOT_PRIVILEGED
  [1044, noDatabase], // ER_DBACCESS_DENIED_ERROR
  [1049, noDatabase], // ER_BAD_DB_ERROR
  [1115, noCollation], // ER_UNKNOWN_CHARACTER_SET
  [1253, noCollation], // ER_COLLATION_CHARSET_MISMATCH
  [1273, noCollation], // ER_UNKNOWN_COLLATION
]);

/** Why one server cannot be used, or undefined when it can. */
async function faultOf(
  database: Config['database'],
  server: Config['database']['server'],
): Promise<DatabaseError | undefined> {
  const one = openDatabase({ ...database, server, readServers: [] });
  try {
    await one.ping(patienceMs);
    return undefined;
  } catch (error) {
    return DatabaseError.from(error);
  } finally {
    await one.close();
  }
}

/**
 * Asks each database server once, so that a mistake in the configuration is seen at the start and not by the first
 * customer. Throws a ConfigError when the server that is written to can never be used like this. One that is away can
 * come back, and without one of those that only answer questions the panel works too: those are lines in the log.
 */
export async function tryDatabase(database: Config['database'], log: Pick<Log, 'warn' | 'error'>): Promise<void> {
  const [fault, ...ofReaders] = await Promise.all(
    [database.server, ...database.readServers].map((server) => faultOf(database, server)),
  );
  ofReaders.forEach((one, index) => {
    if (!one) return;
    const said = mistakes.get(one.number) ?? one.message;
    log.warn({ code: one.code }, `server ${index + 1} of PANEL_DB_READ_HOSTS cannot be used: ${said}`);
  });
  if (!fault) return;
  const mistake = mistakes.get(fault.number);
  if (mistake !== undefined) throw new ConfigError(mistake);
  log.error({ code: fault.code }, fault.message);
}
