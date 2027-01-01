import { afterAll } from 'vitest';
import { openDatabase, type Database } from '../connection/database.ts';
import type { DatabaseOptions } from '../connection/options.ts';
import { readMigrations } from '../migrations/files.ts';
import { createThrowaway, testServer } from './throwaway.ts';

export { relayTo, type Relay } from './relay.ts';

export interface TestDatabase {
  readonly database: Database;
  /** How to reach it, for a program that connects by itself. */
  readonly options: DatabaseOptions;
}

/**
 * A database for one test file, with the old panel's tables and all migrations. Call it once, at the top of
 * the file; it is removed when the tests of the file are done.
 */
export async function testDatabase(): Promise<TestDatabase> {
  const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: readMigrations() });
  const database = openDatabase(options);
  afterAll(async () => {
    await database.close();
    await drop();
  });
  return { database, options };
}
