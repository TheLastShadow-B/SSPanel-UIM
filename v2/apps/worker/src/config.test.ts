import { ConfigError } from '@panel/program';
import { expect, test } from 'vitest';
import { parseConfig, secretsOf } from './config.ts';

const least = { PANEL_DB_HOST: 'db.example.com', PANEL_DB_NAME: 'panel', PANEL_DB_USER: 'panel' };

test('it needs the database and nothing else, and takes the rest from the same keys as the API', () => {
  const config = parseConfig(least);
  expect(config).toMatchObject({
    logLevel: 'info',
    timeZone: 'Asia/Shanghai',
    telegramUrl: 'https://api.telegram.org',
    database: { server: { host: 'db.example.com', port: 3306 }, name: 'panel' },
  });
  expect(() => parseConfig({})).toThrow(ConfigError);
  expect(() => parseConfig({})).toThrow(/PANEL_DB_NAME: .*\nPANEL_DB_USER: /);
});

test('in production the key of the bot never leaves the machine in the clear', () => {
  const plain = { ...least, PANEL_TELEGRAM_URL: 'http://telegram.example.com' };
  expect(() => parseConfig(plain)).toThrow('PANEL_TELEGRAM_URL: must start with https://');
  expect(parseConfig({ ...plain, PANEL_ENV: 'test' }).telegramUrl).toBe('http://telegram.example.com');
});

test('the password of the database is a secret', () => {
  expect(secretsOf(parseConfig({ ...least, PANEL_DB_PASSWORD: 'made-up-password' }))).toEqual(['made-up-password']);
});
