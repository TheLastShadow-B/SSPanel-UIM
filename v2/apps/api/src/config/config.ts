import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  checkValues,
  ConfigError,
  databaseFaults,
  databaseFrom,
  settings,
  valuesOf,
  type DatabaseConfig,
  type Values,
} from '@panel/program';
import type { z } from 'zod';

export { ConfigError, configKeys } from '@panel/program';

export interface Config {
  readonly environment: 'production' | 'development' | 'test';
  readonly logLevel: string;
  readonly http: {
    readonly host: string;
    readonly port: number;
    /** Addresses and ranges of the web servers in front of this one. */
    readonly trustedProxies: readonly string[];
  };
  /** The folder with the built web apps. Without it only the API is answered. */
  readonly webFolder: string | undefined;
  /** The secret that signatures and tokens are made with. */
  readonly key: string;
  readonly baseUrl: string;
  readonly timeZone: string;
  readonly passwords: {
    /** The kind of hash that is written. It never decides how one that is stored is read. */
    readonly method: 'bcrypt' | 'argon2i' | 'argon2id' | 'sha256' | 'sha3';
    /** What the last two kinds mix in. The other kinds carry a salt of their own. */
    readonly salt: string;
  };
  readonly nodeApi: { readonly enabled: boolean; readonly url: string; readonly key: string | undefined };
  readonly subUrl: string;
  readonly database: DatabaseConfig;
  readonly redis: {
    readonly server: { readonly socket: string } | { readonly host: string; readonly port: number };
    readonly db: number;
    readonly login: { readonly user: string | undefined; readonly password: string } | undefined;
    readonly prefix: string;
    readonly connectTimeoutMs: number;
    readonly readTimeoutMs: number;
    /** `authority`: the certificate that the server's one is checked against. Without it, those that Node knows. */
    readonly tls: { readonly authority: string | undefined } | undefined;
  };
}

/** The secrets that the installation itself holds, for keeping them out of the log. */
export const secretsOf = ({ key, nodeApi, database, redis, passwords }: Config): string[] =>
  [key, nodeApi.key, database.password, redis.login?.password, passwords.salt].filter((one) => one !== undefined);

function rulesBetweenKeys(value: z.output<typeof settings>): string[] {
  const wrong = databaseFaults(value);
  if (value.PANEL_NODE_API && value.PANEL_NODE_KEY === undefined) {
    wrong.push('PANEL_NODE_KEY: must not be empty, unless PANEL_NODE_API is false');
  }
  if (value.PANEL_ENV === 'production') {
    for (const key of ['PANEL_BASE_URL', 'PANEL_NODE_API_URL', 'PANEL_SUB_URL'] as const) {
      if (value[key]?.startsWith('http://')) wrong.push(`${key}: must start with https://`);
    }
  }
  return wrong;
}

/** A file that is of no use is found here, and not each time when Redis is connected to. */
function readAuthority(file: string | undefined): string | undefined {
  if (file === undefined) return undefined;
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    throw new ConfigError('PANEL_REDIS_TLS_CA_FILE: names a file that cannot be read');
  }
  try {
    new X509Certificate(content);
  } catch {
    throw new ConfigError('PANEL_REDIS_TLS_CA_FILE: names a file without a certificate');
  }
  return content;
}

/** Turns the values of the environment or the file into the one object that the code uses. */
export function parseConfig(values: Values): Config {
  const value = checkValues(settings, values, rulesBetweenKeys);
  const redisHost = value.PANEL_REDIS_HOST;
  return {
    environment: value.PANEL_ENV,
    logLevel: value.PANEL_LOG_LEVEL,
    http: {
      host: value.PANEL_HTTP_HOST,
      port: value.PANEL_HTTP_PORT,
      trustedProxies: value.PANEL_TRUSTED_PROXIES ?? [],
    },
    webFolder: value.PANEL_WEB_DIR,
    key: value.PANEL_KEY,
    baseUrl: value.PANEL_BASE_URL,
    timeZone: value.PANEL_TIME_ZONE,
    passwords: { method: value.PANEL_PASSWORD_METHOD, salt: value.PANEL_PASSWORD_SALT },
    nodeApi: {
      enabled: value.PANEL_NODE_API,
      url: value.PANEL_NODE_API_URL ?? value.PANEL_BASE_URL,
      key: value.PANEL_NODE_KEY,
    },
    subUrl: value.PANEL_SUB_URL ?? value.PANEL_BASE_URL,
    database: databaseFrom(value),
    redis: {
      server: redisHost.startsWith('/') ? { socket: redisHost } : { host: redisHost, port: value.PANEL_REDIS_PORT },
      db: value.PANEL_REDIS_DB,
      // a user name counts only together with a password
      login:
        value.PANEL_REDIS_PASSWORD === ''
          ? undefined
          : { user: value.PANEL_REDIS_USER || undefined, password: value.PANEL_REDIS_PASSWORD },
      prefix: value.PANEL_REDIS_PREFIX,
      connectTimeoutMs: value.PANEL_REDIS_CONNECT_TIMEOUT,
      readTimeoutMs: value.PANEL_REDIS_READ_TIMEOUT,
      tls: value.PANEL_REDIS_TLS ? { authority: readAuthority(value.PANEL_REDIS_TLS_CA_FILE) } : undefined,
    },
  };
}

/** Reads the configuration, once, when the program starts. */
export const loadConfig = (environment: Values): Config => parseConfig(valuesOf(environment));
