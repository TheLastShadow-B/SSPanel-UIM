import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import type { DatabaseOptions } from '@panel/db/tools';

/** The message names keys, never a value. */
export class SettingsError extends Error {
  override readonly name = 'SettingsError';
}

/**
 * The database that the panel is configured to use: the same keys, file and defaults as the server
 * (docs/configuration.md), but only those of the database, so that nothing else has to be set for this.
 */
export function databaseSettings(environment: NodeJS.ProcessEnv = process.env): DatabaseOptions {
  let fromFile: NodeJS.Dict<string> = {};
  if (environment['PANEL_CONFIG_FILE']) {
    try {
      fromFile = parseEnv(readFileSync(environment['PANEL_CONFIG_FILE'], 'utf8'));
    } catch {
      throw new SettingsError('PANEL_CONFIG_FILE: names a file that cannot be read');
    }
  }
  // an empty value counts as not given
  const value = (key: string): string | undefined => [environment[key], fromFile[key]].find((given) => given);
  const required = (key: string): string => {
    const found = value(key);
    if (found === undefined) throw new SettingsError(`${key}: must not be empty`);
    return found;
  };
  const port = value('PANEL_DB_PORT') ?? '3306';
  if (!/^\d{1,5}$/.test(port)) throw new SettingsError('PANEL_DB_PORT: must be a whole number');
  // with separate servers for reading, the host is the one that is written to and a socket is not used
  const socket = value('PANEL_DB_READ_HOSTS') === undefined ? value('PANEL_DB_SOCKET') : undefined;
  const [charset, collation, tablePrefix] = ['CHARSET', 'COLLATION', 'TABLE_PREFIX'].map((key) =>
    value(`PANEL_DB_${key}`),
  );
  return {
    server: socket === undefined ? { host: required('PANEL_DB_HOST'), port: Number(port) } : { socket },
    name: required('PANEL_DB_NAME'),
    user: required('PANEL_DB_USER'),
    password: value('PANEL_DB_PASSWORD') ?? '',
    ...(charset !== undefined && { charset }),
    ...(collation !== undefined && { collation }),
    ...(tablePrefix !== undefined && { tablePrefix }),
  };
}
