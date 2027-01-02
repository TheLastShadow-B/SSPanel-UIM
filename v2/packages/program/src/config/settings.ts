import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { usualLimits } from '@panel/db';
import { z } from 'zod';
import { isRange } from './range.ts';

/** A setting is wrong or missing. The message names each key and what is expected, never what was given. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

const text = (expected = 'must not be empty') => z.string(expected).min(1, expected);
const oneOf = <const T extends readonly [string, ...string[]]>(...values: T) =>
  z.enum(values, `must be one of: ${values.join(', ')}`);
const yesOrNo = z.enum(['true', 'false'], 'must be true or false').transform((value) => value === 'true');
const whole = (min: number, max: number) => {
  const expected = `must be a whole number from ${min} to ${max}`;
  return z
    .string(expected)
    .regex(/^\d+$/, expected)
    .transform(Number)
    .refine((n) => n >= min && n <= max, expected);
};
const seconds = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'must be a number of seconds, such as 2.5')
  .transform((value) => Math.round(Number(value) * 1000))
  .refine((value) => value > 0, 'must be more than 0 seconds');

/**
 * The database's own limits are set in whole seconds and have to stay below this one. Above a minute the web server in
 * front has given up, and readings that several nodes share could take up all connections (load/shared.ts).
 */
const answerSeconds = seconds.refine((value) => value >= 2000 && value <= 60_000, 'must be from 2 to 60 seconds');

/** The old panel's example file came with this value for both keys and asked for it to be changed. */
const secretKey = text().refine((value) => value !== 'ChangeMe', 'must be changed from the value of the example file');

function isOrigin(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && /^https?:$/.test(url.protocol) && url.origin === value;
}
const origin = text().refine(
  isOrigin,
  'must be an address such as https://example.com, in small letters, with no path and no / at the end',
);

const timeZone = text().refine((value) => {
  // names only, as in PHP: an offset such as +08:00 is not one
  if (!/^[A-Za-z]/.test(value)) return false;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone !== '';
  } catch {
    return false;
  }
}, 'must be the name of a time zone, such as Asia/Shanghai');

const hostName = /^[A-Za-z0-9._-]+$|^\[?[0-9A-Fa-f:]+\]?$/;
const host = text().regex(hostName, 'must be a host name or an address, without a port');
const hosts = text()
  .transform((value) => value.split(',').map((one) => one.trim()))
  .refine(
    (list) => list.every((one) => hostName.test(one)),
    'must be host names or addresses with commas between them',
  );
const ranges = text()
  .transform((value) => value.split(',').map((one) => one.trim()))
  .refine((list) => list.every(isRange), 'must be addresses or ranges such as 192.0.2.0/24, with commas between them');
const path = text().startsWith('/', 'must be a path that starts with /');
// the same rules as in packages/db, but named here by their keys
const charset = text().regex(/^utf8(mb[34])?$/, 'must be utf8mb4 or utf8mb3');
const collation = text().regex(/^\w+$/, 'must be the name of a collation, such as utf8mb4_unicode_ci');
const nothing = z.string().max(0, 'must be empty: a table prefix is not supported');

/**
 * Every key of every program, by the name it has in the environment or the file. They can share one file, so each of
 * them knows all keys and uses those that it needs. docs/configuration.md explains each one, and a test compares the two.
 */
export const settings = z.object({
  PANEL_ENV: oneOf('production', 'development', 'test').default('production'),
  PANEL_LOG_LEVEL: oneOf('fatal', 'error', 'warn', 'info', 'debug', 'trace').default('info'),
  PANEL_HTTP_HOST: host.default('127.0.0.1'),
  PANEL_HTTP_PORT: whole(0, 65535).default(3000),
  PANEL_TRUSTED_PROXIES: ranges.optional(),
  PANEL_WEB_DIR: path.optional(),

  PANEL_KEY: secretKey,
  PANEL_BASE_URL: origin,
  PANEL_TIME_ZONE: timeZone.default('Asia/Shanghai'),
  PANEL_PASSWORD_METHOD: oneOf('bcrypt', 'argon2i', 'argon2id', 'sha256', 'sha3').default('bcrypt'),
  PANEL_PASSWORD_SALT: z.string().default(''),

  PANEL_NODE_API: yesOrNo.default(true),
  PANEL_NODE_API_URL: origin.optional(),
  PANEL_NODE_KEY: secretKey.optional(),
  PANEL_SUB_URL: origin.optional(),

  PANEL_DB_HOST: host.optional(),
  PANEL_DB_SOCKET: path.optional(),
  PANEL_DB_PORT: whole(1, 65535).default(3306),
  PANEL_DB_NAME: text(),
  PANEL_DB_USER: text(),
  PANEL_DB_PASSWORD: z.string().default(''),
  PANEL_DB_READ_HOSTS: hosts.optional(),
  PANEL_DB_CHARSET: charset.default('utf8mb4'),
  PANEL_DB_COLLATION: collation.optional(),
  PANEL_DB_TABLE_PREFIX: nothing.default(''),
  PANEL_DB_CONNECT_TIMEOUT: seconds.default(usualLimits.connectTimeoutMs),
  PANEL_DB_READ_TIMEOUT: answerSeconds.default(usualLimits.readTimeoutMs),

  PANEL_REDIS_HOST: z
    .union([host, path], 'must be a host name, an address, or the path of a socket')
    .default('127.0.0.1'),
  PANEL_REDIS_PORT: whole(1, 65535).default(6379),
  PANEL_REDIS_DB: whole(0, 65535).default(0),
  PANEL_REDIS_USER: z.string().default(''),
  PANEL_REDIS_PASSWORD: z.string().default(''),
  PANEL_REDIS_PREFIX: text().default('panel:'),
  PANEL_REDIS_CONNECT_TIMEOUT: seconds.default(2000),
  PANEL_REDIS_READ_TIMEOUT: seconds.default(8000),
  PANEL_REDIS_TLS: yesOrNo.default(false),
  PANEL_REDIS_TLS_CA_FILE: path.optional(),

  PANEL_TELEGRAM_URL: origin.default('https://api.telegram.org'),
});

/** The names of all keys, for the test that compares them with the documentation. */
export const configKeys: readonly string[] = Object.keys(settings.shape);

export interface DatabaseConfig {
  readonly server: { readonly socket: string } | { readonly host: string; readonly port: number };
  /** Servers that only answer questions. Empty: the one above does everything. */
  readonly readServers: readonly { readonly host: string; readonly port: number }[];
  readonly name: string;
  readonly user: string;
  readonly password: string;
  readonly charset: string;
  readonly collation: string;
  readonly tablePrefix: string;
  /** For a free or a new connection. */
  readonly connectTimeoutMs: number;
  /** For the answer to one question. */
  readonly readTimeoutMs: number;
}

/** The keys that say how the database is reached. */
export type DatabaseValues = Pick<
  z.output<typeof settings>,
  Extract<keyof z.output<typeof settings>, `PANEL_DB_${string}`>
>;

/** What is wrong with them together, although each one by itself is right. */
export function databaseFaults(value: DatabaseValues): string[] {
  const wrong: string[] = [];
  if (value.PANEL_DB_HOST === undefined && value.PANEL_DB_SOCKET === undefined) {
    wrong.push('PANEL_DB_HOST: must not be empty, unless PANEL_DB_SOCKET is given');
  }
  if (value.PANEL_DB_READ_HOSTS && value.PANEL_DB_HOST === undefined) {
    wrong.push('PANEL_DB_HOST: must name the server that is written to when PANEL_DB_READ_HOSTS is given');
  }
  return wrong;
}

export function databaseFrom(value: DatabaseValues): DatabaseConfig {
  // with separate servers for reading, the host is the one that is written to and a socket is not used
  const socket = value.PANEL_DB_READ_HOSTS ? undefined : value.PANEL_DB_SOCKET;
  return {
    server: socket === undefined ? { host: value.PANEL_DB_HOST ?? '', port: value.PANEL_DB_PORT } : { socket },
    readServers: (value.PANEL_DB_READ_HOSTS ?? []).map((one) => ({ host: one, port: value.PANEL_DB_PORT })),
    name: value.PANEL_DB_NAME,
    user: value.PANEL_DB_USER,
    password: value.PANEL_DB_PASSWORD,
    charset: value.PANEL_DB_CHARSET,
    collation: value.PANEL_DB_COLLATION ?? `${value.PANEL_DB_CHARSET}_unicode_ci`,
    tablePrefix: value.PANEL_DB_TABLE_PREFIX,
    connectTimeoutMs: value.PANEL_DB_CONNECT_TIMEOUT,
    readTimeoutMs: value.PANEL_DB_READ_TIMEOUT,
  };
}

/** The values as they were given, before anybody has looked at them. */
export type Values = Readonly<Record<string, string | undefined>>;

/**
 * Checks the keys that a program needs, each one and then all of them together. Everything that is wrong is named at
 * once. An empty value counts as not given.
 */
export function checkValues<T>(schema: z.ZodType<T>, values: Values, faults: (value: T) => string[]): T {
  const given = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined && value !== ''));
  const result = schema.safeParse(given);
  const wrong = result.success
    ? faults(result.data)
    : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  if (!result.success || wrong.length > 0) throw new ConfigError(wrong.join('\n'));
  return result.data;
}

/**
 * Everything that is given to a program when it starts. PANEL_CONFIG_FILE may name a file of KEY=value
 * lines; a value in the environment wins over the same key in the file.
 */
export function valuesOf(environment: Values): Values {
  const file = environment['PANEL_CONFIG_FILE'];
  if (file === undefined || file === '') return environment;
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    throw new ConfigError('PANEL_CONFIG_FILE: names a file that cannot be read');
  }
  const fromFile = parseEnv(content);
  // in the environment there are keys of other programs; in the file, an unknown key is a slip of the pen
  const unknown = Object.keys(fromFile).filter((key) => !configKeys.includes(key));
  if (unknown.length > 0) {
    // what stands before the = on a broken line can be part of a secret
    const names = unknown.map((key) => (/^[A-Z][A-Z0-9_]*$/.test(key) ? key : 'a line of PANEL_CONFIG_FILE'));
    throw new ConfigError(names.map((name) => `${name}: is not a key of the configuration`).join('\n'));
  }
  const given = Object.entries(environment).filter(([, value]) => value !== undefined && value !== '');
  return { ...fromFile, ...Object.fromEntries(given) };
}
