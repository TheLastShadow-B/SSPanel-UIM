import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { databaseSettings } from './settings.ts';

const given = { PANEL_DB_HOST: 'db.example.com', PANEL_DB_NAME: 'panel', PANEL_DB_USER: 'panel' };

test('the settings have the defaults of the server, and an empty value counts as not given', () => {
  expect(databaseSettings({ ...given, PANEL_DB_PORT: '' })).toEqual({
    server: { host: 'db.example.com', port: 3306 },
    name: 'panel',
    user: 'panel',
    password: '',
  });
  expect(databaseSettings({ ...given, PANEL_DB_SOCKET: '/run/db.sock' }).server).toEqual({ socket: '/run/db.sock' });
  const separate = { ...given, PANEL_DB_SOCKET: '/run/db.sock', PANEL_DB_READ_HOSTS: 'r.example.com' };
  expect(databaseSettings(separate).server).toEqual({ host: 'db.example.com', port: 3306 });
});

test('the environment wins over the file, and a message names the key and not the value', () => {
  const folder = mkdtempSync(join(tmpdir(), 'panel-settings-'));
  try {
    const file = join(folder, 'panel.env');
    writeFileSync(file, 'PANEL_DB_NAME=from-file\nPANEL_DB_PASSWORD=from-file\n');
    expect(databaseSettings({ ...given, PANEL_CONFIG_FILE: file })).toMatchObject({
      name: 'panel',
      password: 'from-file',
    });
  } finally {
    rmSync(folder, { recursive: true });
  }
  expect(() => databaseSettings({ ...given, PANEL_DB_NAME: '' })).toThrow('PANEL_DB_NAME: must not be empty');
  expect(() => databaseSettings({ ...given, PANEL_DB_PORT: 'secret' })).toThrow(
    /^PANEL_DB_PORT: must be a whole number$/,
  );
});
