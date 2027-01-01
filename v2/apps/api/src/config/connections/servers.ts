import { DatabaseError, openDatabase } from '@panel/db';
import { baselineFiles, inSession, migrate, readMigrations, type DatabaseOptions } from '@panel/db/tools';
import { loadConfig, type Config } from '../config.ts';
import { now, usual } from './program.ts';

/*
 * The servers of `panel check connections`. v2/tools/server/connections.sh starts them, empty, for one run of the check.
 */
function given(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not set: only \`panel check connections\` starts the servers for this`);
  return value;
}
const name = given('PANEL_CONNECTIONS');
/** The password of the servers' own administrators. */
const rootPassword = given('PANEL_CONNECTIONS_PASSWORD');

export const hosts = {
  writer: `${name}-writer`,
  reader: `${name}-reader`,
  redis: `${name}-redis`,
  lockedRedis: `${name}-redis-locked`,
};
export const sockets = { database: '/connections/database/mysqld.sock', redis: '/connections/redis/redis.sock' };
/** A folder that both Redis see as /data. */
export const redisFolder = '/connections/redis';
export const redisRoot = { PANEL_REDIS_HOST: hosts.lockedRedis, PANEL_REDIS_PASSWORD: rootPassword };

export const panelUser = { PANEL_DB_USER: 'panel', PANEL_DB_PASSWORD: 'the-password-of-the-database' };
/** The environment of a panel that uses the server that is written to and nothing else. */
export const byHost = { PANEL_DB_HOST: hosts.writer, PANEL_DB_NAME: 'panel', ...panelUser };

/** From the environment to the configuration, in the way of the program. */
export const configOf = (environment: Readonly<Record<string, string>>): Config =>
  loadConfig({ ...usual, ...byHost, ...environment });

const asRoot = (host: string, database: string): DatabaseOptions => ({
  server: { host, port: 3306 },
  name: database,
  user: 'root',
  password: rootPassword,
});

/** Tries again until the server is there. It takes some seconds to set itself up. */
async function whenReady<T>(work: () => Promise<T>): Promise<T> {
  const until = now() + 80_000;
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof DatabaseError) || !error.isAway || now() > until) throw error;
      await new Promise((go) => setTimeout(go, 200));
    }
  }
}

/** One statement on a server, past everything that is tested. */
export const look = (host: string, statement: string): Promise<unknown> =>
  inSession(asRoot(host, 'panel'), (session) => session.value(statement));

/**
 * Gives a server a database for this test file, which is the panel's with its tables. Two servers with the same database
 * can be told apart by the name of the panel in it, which is the name of the server.
 */
export async function fillDatabase(host: string, database = 'panel'): Promise<void> {
  const options = asRoot(host, database);
  await whenReady(() =>
    inSession(
      options,
      async (session) => {
        await session.run(`DROP DATABASE IF EXISTS \`${database}\``);
        await session.run(`CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        const { PANEL_DB_USER: user, PANEL_DB_PASSWORD: password } = panelUser;
        await session.run(`CREATE USER IF NOT EXISTS '${user}'@'%' IDENTIFIED BY '${password}'`);
        await session.run(`CREATE USER IF NOT EXISTS '${user}'@'localhost' IDENTIFIED BY '${password}'`);
        await session.run(`GRANT ALL ON \`${database}\`.* TO '${user}'@'%', '${user}'@'localhost'`);
      },
      { inside: false },
    ),
  );
  const files = baselineFiles();
  await inSession(
    options,
    async (session) => {
      await session.run(files['schema.sql']);
      await session.run(files['data.sql']);
    },
    { scripts: true },
  );
  await migrate(options, { files: readMigrations() });
  const root = openDatabase(options);
  await root.unit().deleteFrom('config').where('item', '=', 'app_name').execute();
  await root.unit().insertInto('config').values({ item: 'app_name', value: host }).execute();
  await root.close();
}
