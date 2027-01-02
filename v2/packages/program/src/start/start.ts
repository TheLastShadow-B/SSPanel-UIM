import type { Clock } from '@panel/core';
import { openDatabase, type Database } from '@panel/db';
import { ConfigError, type DatabaseConfig, type Values } from '../config/settings.ts';
import { describeFailure } from '../log/failure.ts';
import { createLog, type Log } from '../log/log.ts';
import { tryDatabase } from './database.ts';

/** What every program of the panel has after its start, and how it ends. */
export interface Started<C> {
  readonly config: C;
  readonly log: Log;
  readonly database: Database;
  /** Ends the program with what is wrong with its configuration. */
  readonly refuse: (message: string) => never;
  /** Ends the program after an error that leaves it of no use. */
  readonly fail: (error: unknown, message: string) => never;
  /**
   * Asks each database server once. Only what no waiting can mend ends the program, also when the database says so
   * late; one that is away is a line in the log.
   */
  readonly lookAtDatabase: () => Promise<void>;
  /** Lets `end` finish what is going on when the system asks the program to stop, and then closes the database. */
  readonly endWith: (end: () => Promise<void>) => void;
}

/** Ends a program that cannot start, in words for whoever started it. */
function refusal(name: string): (message: string) => never {
  return (message) => {
    console.error(`${name}: the configuration is not valid\n${message}`);
    process.exit(1);
  };
}

/** The start of every program of the panel: it reads the configuration, opens the log, and connects to the database. */
export function startProgram<C extends { readonly logLevel: string; readonly database: DatabaseConfig }>({
  name,
  clock,
  load,
  secretsOf,
}: {
  /** As it calls itself when it cannot start. */
  readonly name: string;
  readonly clock: Clock;
  readonly load: (environment: Values) => C;
  /** What must never stand in the log. It is asked for again each time. */
  readonly secretsOf: (config: C) => readonly string[];
}): Started<C> {
  const refuse: Started<C>['refuse'] = refusal(name);
  const readConfig = (): C => {
    try {
      return load(process.env);
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      return refuse(error.message);
    }
  };
  const config = readConfig();
  const log = createLog(clock, config.logLevel);

  const fail: Started<C>['fail'] = (error, message) => {
    log.fatal({ error: describeFailure(error, secretsOf(config)) }, message);
    process.exit(1);
  };
  process.on('uncaughtException', (error) => fail(error, 'an error that nothing caught'));

  const connect = (): Database => {
    try {
      return openDatabase(config.database);
    } catch (error) {
      return fail(error, 'the settings of the database cannot be used');
    }
  };
  const database = connect();

  return {
    config,
    log,
    database,
    refuse,
    fail,
    lookAtDatabase: () =>
      tryDatabase(config.database, log).catch((error: unknown) => {
        if (error instanceof ConfigError) refuse(error.message);
        throw error;
      }),
    endWith: (end) => {
      let stopping = false;
      const stop = async (signal: string): Promise<void> => {
        if (stopping) return;
        stopping = true;
        log.info({ signal }, 'stopping');
        await end();
        const cut = await database.close();
        if (cut > 0) {
          log.warn({ connections: cut }, 'the database gave no answer on these connections, so they were cut off');
        }
        log.info('stopped');
      };
      for (const signal of ['SIGTERM', 'SIGINT']) {
        process.on(signal, () => {
          void stop(signal);
        });
      }
    },
  };
}
