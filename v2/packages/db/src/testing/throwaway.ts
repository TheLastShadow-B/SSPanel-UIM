import { randomBytes } from 'node:crypto';
import { applyBaseline } from '../baseline/baseline.ts';
import type { DatabaseOptions, ServerAddress } from '../connection/options.ts';
import { inSession, quoteName, Session } from '../connection/session.ts';
import type { MigrationFile } from '../migrations/files.ts';
import { migrate } from '../migrations/runner.ts';

/** A server on which databases can be made, if their names begin with the prefix. */
export interface TestServer {
  readonly server: ServerAddress;
  readonly user: string;
  readonly password: string;
  readonly prefix: string;
}

/** The server for tests, as the environment names it. */
export function testServer(environment: NodeJS.ProcessEnv = process.env): TestServer {
  const value = (key: string): string => {
    const found = environment[key];
    if (!found) throw new Error(`${key} is not set: this needs the database server for tests`);
    return found;
  };
  return {
    server: { host: value('PANEL_DB_HOST'), port: Number(value('PANEL_DB_PORT')) },
    user: value('PANEL_DB_USER'),
    password: value('PANEL_DB_PASSWORD'),
    prefix: value('PANEL_DB_PREFIX'),
  };
}

export interface Throwaway {
  readonly options: DatabaseOptions;
  readonly drop: () => Promise<void>;
}

/*
 * While a run uses its database, it holds a lock with the same name. The lock belongs to a connection, so it
 * is free as soon as the run is over, however it ended. A database whose lock is free belongs to nobody.
 */
const takeLock = async (session: Session, name: string): Promise<boolean> =>
  (await session.value('SELECT GET_LOCK(?, 0)', [name])) === 1;

async function removeLeftovers(session: Session, family: string): Promise<void> {
  for (const row of await session.rows('SHOW DATABASES')) {
    const name = String(Object.values(row)[0]);
    if (!name.startsWith(family) || !(await takeLock(session, name))) continue;
    await session.run(`DROP DATABASE IF EXISTS ${quoteName(name)}`);
    await session.run('DO RELEASE_LOCK(?)', [name]);
  }
}

/**
 * Makes a database with the baseline and the given migrations, or an empty one. The leftovers of runs that
 * were killed are removed first, those of runs that are still going are not.
 */
export async function createThrowaway(
  { server, user, password, prefix }: TestServer,
  content: { readonly baseline: boolean; readonly migrations: readonly MigrationFile[] },
): Promise<Throwaway> {
  const family = `${prefix}test_`;
  const name = `${family}${randomBytes(6).toString('hex')}`;
  const options: DatabaseOptions = { server, user, password, name };
  const holder = await Session.open(options, { inside: false });
  const drop = async (): Promise<void> => {
    await holder.run(`DROP DATABASE IF EXISTS ${quoteName(name)}`);
    await holder.close();
  };
  try {
    await removeLeftovers(holder, family);
    await takeLock(holder, name);
    await holder.run(`CREATE DATABASE ${quoteName(name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    if (content.baseline) await inSession(options, applyBaseline, { scripts: true });
    if (content.migrations.length > 0) await migrate(options, { files: content.migrations });
  } catch (error) {
    await drop();
    throw error;
  }
  return { options, drop };
}
