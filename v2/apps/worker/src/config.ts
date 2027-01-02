import {
  checkValues,
  databaseFaults,
  databaseFrom,
  settings,
  valuesOf,
  type DatabaseConfig,
  type Values,
} from '@panel/program';
import type { z } from 'zod';

export interface Config {
  readonly logLevel: string;
  /** In which the operator reads times. */
  readonly timeZone: string;
  readonly telegramUrl: string;
  readonly database: DatabaseConfig;
}

/** The keys that the worker uses. What else stands in the file is for other programs. */
const own = settings.pick({
  PANEL_ENV: true,
  PANEL_LOG_LEVEL: true,
  PANEL_TIME_ZONE: true,
  PANEL_TELEGRAM_URL: true,
  PANEL_DB_HOST: true,
  PANEL_DB_SOCKET: true,
  PANEL_DB_PORT: true,
  PANEL_DB_NAME: true,
  PANEL_DB_USER: true,
  PANEL_DB_PASSWORD: true,
  PANEL_DB_READ_HOSTS: true,
  PANEL_DB_CHARSET: true,
  PANEL_DB_COLLATION: true,
  PANEL_DB_TABLE_PREFIX: true,
  PANEL_DB_CONNECT_TIMEOUT: true,
  PANEL_DB_READ_TIMEOUT: true,
});

/** The secrets that the configuration holds, for keeping them out of the log. */
export const secretsOf = ({ database }: Config): string[] => [database.password];

function rulesBetweenKeys(value: z.output<typeof own>): string[] {
  const wrong = databaseFaults(value);
  // the key of the bot is a part of every address that is asked there
  if (value.PANEL_ENV === 'production' && value.PANEL_TELEGRAM_URL.startsWith('http://')) {
    wrong.push('PANEL_TELEGRAM_URL: must start with https://');
  }
  return wrong;
}

export function parseConfig(values: Values): Config {
  const value = checkValues(own, values, rulesBetweenKeys);
  return {
    logLevel: value.PANEL_LOG_LEVEL,
    timeZone: value.PANEL_TIME_ZONE,
    telegramUrl: value.PANEL_TELEGRAM_URL,
    database: databaseFrom(value),
  };
}

/** Reads the configuration, once, when the program starts. */
export const loadConfig = (environment: Values): Config => parseConfig(valuesOf(environment));
