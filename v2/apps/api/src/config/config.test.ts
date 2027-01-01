import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { ConfigError, configKeys, loadConfig, parseConfig, secretsOf } from './config.ts';

const minimum = {
  PANEL_KEY: 'k',
  PANEL_BASE_URL: 'https://panel.example.com',
  PANEL_NODE_KEY: 'n',
  PANEL_DB_HOST: 'localhost',
  PANEL_DB_NAME: 'panel',
  PANEL_DB_USER: 'panel',
};
const folder = mkdtempSync(join(tmpdir(), 'panel-config-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error instanceof Error ? error.message : '';
  }
  throw new Error('it was accepted');
}

test('the least that is needed, and what the rest becomes', () => {
  expect(parseConfig(minimum)).toMatchObject({
    environment: 'production',
    http: { host: '127.0.0.1', port: 3000 },
    webFolder: undefined,
    timeZone: 'Asia/Shanghai',
    nodeApi: { enabled: true, url: 'https://panel.example.com', key: 'n' },
    subUrl: 'https://panel.example.com',
    database: {
      server: { host: 'localhost', port: 3306 },
      readServers: [],
      charset: 'utf8mb4',
      tablePrefix: '',
      connectTimeoutMs: 10_000,
      readTimeoutMs: 20_000,
    },
    redis: { server: { host: '127.0.0.1', port: 6379 }, db: 0, connectTimeoutMs: 2000, readTimeoutMs: 8000 },
    passwords: { method: 'bcrypt', salt: '' },
  });
});

test('every secret is in the list of what is kept out of the log', () => {
  const secrets = {
    PANEL_KEY: 'secret-1',
    PANEL_NODE_KEY: 'secret-2',
    PANEL_DB_PASSWORD: 'secret-3',
    PANEL_REDIS_PASSWORD: 'secret-4',
    PANEL_PASSWORD_SALT: 'secret-5',
  };
  expect(secretsOf(parseConfig({ ...minimum, ...secrets })).sort()).toEqual(Object.values(secrets));
});

test('every key that is missing is named', () => {
  const message = messageOf(() => parseConfig({}));
  for (const key of ['PANEL_KEY', 'PANEL_BASE_URL', 'PANEL_DB_NAME', 'PANEL_DB_USER']) {
    expect(message).toContain(`${key}: must not be empty`);
  }
  expect(messageOf(() => parseConfig({ ...minimum, PANEL_DB_HOST: '' }))).toMatch(/^PANEL_DB_HOST: /);
  expect(messageOf(() => parseConfig({ ...minimum, PANEL_NODE_KEY: undefined }))).toMatch(/^PANEL_NODE_KEY: /);
  expect(parseConfig({ ...minimum, PANEL_NODE_KEY: undefined, PANEL_NODE_API: 'false' }).nodeApi.enabled).toBe(false);
});

test('a wrong value is refused by the name of its key, and never repeated', () => {
  for (const [key, value] of [
    ['PANEL_ENV', 'wrong-value'],
    ['PANEL_HTTP_PORT', '65536'],
    ['PANEL_HTTP_PORT', '80wrong-value'],
    ['PANEL_WEB_DIR', 'wrong-value'],
    ['PANEL_KEY', 'ChangeMe'],
    ['PANEL_NODE_KEY', 'ChangeMe'],
    ['PANEL_BASE_URL', 'https://wrong-value.example.com/'],
    ['PANEL_BASE_URL', 'https://wrong-value.example.com/panel'],
    ['PANEL_BASE_URL', 'https://user:wrong-value@example.com'],
    ['PANEL_BASE_URL', 'http://wrong-value.example.com'],
    ['PANEL_SUB_URL', 'wrong-value.example.com'],
    ['PANEL_NODE_API_URL', 'http://wrong-value.example.com'],
    ['PANEL_NODE_API', 'wrong-value'],
    ['PANEL_TIME_ZONE', 'Asia/wrong-value'],
    ['PANEL_TIME_ZONE', '+08:00'],
    ['PANEL_DB_HOST', 'mysql://wrong-value'],
    ['PANEL_DB_SOCKET', 'wrong-value'],
    ['PANEL_DB_PORT', '0'],
    ['PANEL_DB_READ_HOSTS', 'one,,wrong-value'],
    ['PANEL_DB_CHARSET', 'wrong-value'],
    ['PANEL_DB_COLLATION', 'wrong-value'],
    ['PANEL_DB_TABLE_PREFIX', 'wrong-value'],
    ['PANEL_DB_CONNECT_TIMEOUT', '0'],
    ['PANEL_DB_READ_TIMEOUT', 'wrong-value'],
    ['PANEL_DB_READ_TIMEOUT', '1.9'],
    ['PANEL_DB_READ_TIMEOUT', '60.1'],
    ['PANEL_REDIS_HOST', 'tls://wrong-value'],
    ['PANEL_REDIS_PORT', '-1'],
    ['PANEL_REDIS_CONNECT_TIMEOUT', '0'],
    ['PANEL_REDIS_READ_TIMEOUT', 'wrong-value'],
    ['PANEL_REDIS_TLS', '1'],
    ['PANEL_REDIS_TLS_CA_FILE', 'wrong-value'],
    ['PANEL_PASSWORD_METHOD', 'wrong-value'],
  ] as const) {
    const message = messageOf(() => parseConfig({ ...minimum, [key]: value }));
    expect(message.split('\n').map((line) => line.split(':')[0])).toEqual([key]);
    expect(message).not.toContain('wrong-value');
  }
});

test('the values of the old panel keep their meaning', () => {
  // a socket wins over the host
  expect(parseConfig({ ...minimum, PANEL_DB_SOCKET: '/run/mysqld/mysqld.sock' }).database.server).toEqual({
    socket: '/run/mysqld/mysqld.sock',
  });
  // separate servers for reading: the host is the one that is written to, and the socket is not used
  const split = parseConfig({
    ...minimum,
    PANEL_DB_SOCKET: '/x',
    PANEL_DB_READ_HOSTS: '192.0.2.1, 192.0.2.2',
  }).database;
  expect(split.server).toEqual({ host: 'localhost', port: 3306 });
  expect(split.readServers.map(({ host }) => host)).toEqual(['192.0.2.1', '192.0.2.2']);
  expect(parseConfig({ ...minimum, PANEL_REDIS_HOST: '/run/redis.sock' }).redis.server).toEqual({
    socket: '/run/redis.sock',
  });
  // a Redis user counts only together with a password
  expect(parseConfig({ ...minimum, PANEL_REDIS_USER: 'u' }).redis.login).toBeUndefined();
  expect(parseConfig({ ...minimum, PANEL_REDIS_PASSWORD: 'p' }).redis.login).toEqual({
    user: undefined,
    password: 'p',
  });
  expect(parseConfig({ ...minimum, PANEL_REDIS_CONNECT_TIMEOUT: '2.5' }).redis.connectTimeoutMs).toBe(2500);
  for (const zone of ['UTC', 'PRC', 'Europe/Berlin']) {
    expect(parseConfig({ ...minimum, PANEL_TIME_ZONE: zone }).timeZone).toBe(zone);
  }
  expect(parseConfig({ ...minimum, PANEL_ENV: 'development', PANEL_BASE_URL: 'http://localhost:5173' }).baseUrl).toBe(
    'http://localhost:5173',
  );
});

test('the limits for the database are given in seconds, and are those of the program that asks it', () => {
  const { database } = parseConfig({ ...minimum, PANEL_DB_CONNECT_TIMEOUT: '0.5', PANEL_DB_READ_TIMEOUT: '2' });
  expect([database.connectTimeoutMs, database.readTimeoutMs]).toEqual([500, 2000]);
});

test('a file gives values too, and the environment wins', () => {
  const file = join(folder, 'panel.env');
  writeFileSync(file, `# the panel\nPANEL_KEY="from the file"\nPANEL_HTTP_PORT=8080\nPANEL_DB_NAME=from-file\n`);
  const config = loadConfig({ ...minimum, PANEL_KEY: undefined, PANEL_CONFIG_FILE: file });
  expect([config.key, config.http.port, config.database.name]).toEqual(['from the file', 8080, 'panel']);

  writeFileSync(file, 'PANEL_DB_PASWORD=wrong-value\nPANEL_KEY wrong-value = x\n');
  const message = messageOf(() => loadConfig({ ...minimum, PANEL_CONFIG_FILE: file }));
  expect(message).toContain('PANEL_DB_PASWORD: is not a key');
  expect(message).not.toContain('wrong-value');
  expect(messageOf(() => loadConfig({ PANEL_CONFIG_FILE: join(folder, 'none') }))).toMatch(/^PANEL_CONFIG_FILE: /);
});

const repository = resolve(import.meta.dirname, '../../../../..');
const [, ours = '', old = ''] = readFileSync(resolve(repository, 'v2/docs/configuration.md'), 'utf8').split(/^## .*$/m);
const rows = (section: string): string[][] =>
  section
    .split('\n')
    .filter((line) => line.startsWith('| `'))
    .map((line) =>
      line
        .split('|')
        .map((cell) => cell.trim())
        .slice(1, -1),
    );
const plain = (cell = ''): string => cell.replaceAll('`', '');

test('the documentation has every key of the code, and no other', () => {
  expect(
    rows(ours)
      .map(([key]) => plain(key))
      .sort(),
  ).toEqual(['PANEL_CONFIG_FILE', ...configKeys].sort());
});

test('the documentation says of every key of the old panel where it went', () => {
  const example = readFileSync(resolve(repository, 'config/.config.example.php'), 'utf8');
  const keys = [...example.matchAll(/^\s*\$_ENV\['(\w+)'\]\s*=/gm)].map(([, key]) => key);
  expect(keys).toHaveLength(83);
  expect(rows(old).map(([key]) => plain(key))).toEqual(keys);
  for (const [key, place, note] of rows(old)) {
    if (/^`PANEL_\w+`$/.test(place ?? ''))
      expect([key, configKeys]).toEqual([key, expect.arrayContaining([plain(place)])]);
    else {
      expect([key, place]).toEqual([
        key,
        expect.stringMatching(/^(database setting( `\w+`)?|later task|no longer needed)$/),
      ]);
      expect([key, note]).toEqual([key, expect.stringMatching(/\w/)]);
    }
  }
});
