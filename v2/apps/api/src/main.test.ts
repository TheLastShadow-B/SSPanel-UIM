import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Agent } from 'node:http';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { json } from 'node:stream/consumers';
import { systemClock } from '@panel/core';
import { relayTo, testDatabase } from '@panel/db/testing';
import { afterAll, afterEach, expect, test } from 'vitest';
import { fetchFrom } from './testing/harness.ts';

const values = {
  PANEL_ENV: 'test',
  PANEL_KEY: 'the-key-of-the-installation',
  PANEL_BASE_URL: 'https://panel.example.com',
  PANEL_NODE_KEY: 'n',
  PANEL_DB_HOST: '127.0.0.1',
  PANEL_DB_NAME: 'panel',
  PANEL_DB_USER: 'panel',
  PANEL_HTTP_PORT: '0',
};
const { options } = await testDatabase();
if (!('host' in options.server)) throw new Error('the database server for tests has no host');
const real = {
  PANEL_DB_HOST: options.server.host,
  PANEL_DB_PORT: String(options.server.port),
  PANEL_DB_NAME: options.name,
  PANEL_DB_USER: options.user,
  PANEL_DB_PASSWORD: options.password,
};

const running = new Set<ChildProcess>();
afterEach(() => {
  for (const child of running) child.kill('SIGKILL');
  running.clear();
});

/** Starts the server as its own program, with these values and nothing else of this environment. */
function start(environment: Record<string, string>, program = 'main.ts', ...args: string[]) {
  const child = spawn(process.execPath, [resolve(import.meta.dirname, program), ...args], {
    env: { PATH: process.env['PATH'], ...environment },
  });
  running.add(child);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      output += text;
    });
  }
  const until = async (pattern: RegExp): Promise<RegExpExecArray> => {
    for (;;) {
      const found = pattern.exec(output);
      if (found) return found;
      if (child.exitCode !== null) throw new Error(`it ended before ${String(pattern)}: ${output}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  return { child, until, ended: once(child, 'exit'), output: () => output };
}

test('it listens on 127.0.0.1, answers, and stops cleanly on SIGTERM', async () => {
  const redis = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('PANEL_REDIS_')));
  const server = start({ ...values, ...real, ...redis });
  const [, port] = await server.until(/"host":"127\.0\.0\.1","port":(\d+),"msg":"listening"/);

  // a connection that is kept alive must not hold the server back
  const agent = new Agent({ keepAlive: true });
  const response = await fetchFrom(Number(port), '/api/v1/health?key=x', { agent });
  expect(response.statusCode).toBe(200);
  expect(await json(response)).toEqual({ data: { up: true, database: true, redis: true } });

  server.child.kill('SIGTERM');
  expect(await server.ended).toEqual([0, null]);
  expect(server.output()).toContain('"msg":"stopped"');
  expect(server.output()).toContain('"route":"/api/v1/health","status":200');
  agent.destroy();
});

test('a wrong configuration stops the start and names the key, not the value', async () => {
  const server = start({ ...values, PANEL_BASE_URL: 'a-wrong-value', PANEL_DB_NAME: '' });
  expect(await server.ended).toEqual([1, null]);
  expect(server.output()).toContain('PANEL_BASE_URL: must be an address');
  expect(server.output()).toContain('PANEL_DB_NAME: must not be empty');
  expect(server.output()).not.toMatch(/a-wrong-value|the-key-of-the-installation|\n\s+at /);
});

test('without a database it starts all the same, and says so', async () => {
  const server = start({ ...values, PANEL_DB_PORT: '1', PANEL_DB_PASSWORD: 'the-password-of-the-database' });
  const [, port] = await server.until(/"port":(\d+),"msg":"listening"/);
  const response = await fetchFrom(Number(port), '/api/v1/health');
  expect(await json(response)).toMatchObject({ data: { up: true, database: false } });
  server.child.kill('SIGTERM');
  expect(await server.ended).toEqual([0, null]);
  expect(server.output()).not.toContain('the-password-of-the-database');
});

test('a table prefix stops the start', async () => {
  const server = start({ ...values, PANEL_DB_TABLE_PREFIX: 'x_' });
  expect(await server.ended).toEqual([1, null]);
  expect(server.output()).toContain('a table prefix is not supported');
});

test('a port that is taken stops the start', async () => {
  const first = start(values);
  const [, port = ''] = await first.until(/"port":(\d+),"msg":"listening"/);
  const second = start({ ...values, PANEL_HTTP_PORT: port });
  expect(await second.ended).toEqual([1, null]);
  expect(second.output()).toContain('"msg":"cannot listen"');
});

test('a folder without the web apps stops the start and names the key', async () => {
  const server = start({ ...values, PANEL_WEB_DIR: '/nothing-here' });
  expect(await server.ended).toEqual([1, null]);
  expect(server.output()).toMatch(/PANEL_WEB_DIR: must be a folder with the built web apps; \w+\/index\.html/);
});

/** Stands between the program and its database, so that the database can go away and come back. */
function relay(to: { host: string; port: number }) {
  const open = new Set<Socket>();
  const server = createServer((near) => {
    const far = connect(to);
    for (const [one, other] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(one);
      one.on('error', () => undefined).on('close', () => other.destroy());
      one.pipe(other);
    }
  });
  return {
    listen: async (port: number): Promise<number> => {
      server.listen(port, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      return typeof address === 'object' && address !== null ? address.port : 0;
    },
    stop: async (): Promise<void> => {
      const closed = once(server, 'close');
      server.close();
      for (const socket of open) socket.destroy();
      open.clear();
      await closed;
    },
  };
}

test('a database that stops is reported, and used again when it is back', async () => {
  if (!('host' in options.server)) throw new Error('the database server for tests has no host');
  const between = relay(options.server);
  const databasePort = await between.listen(0);
  const server = start({ ...values, ...real, PANEL_DB_HOST: '127.0.0.1', PANEL_DB_PORT: String(databasePort) });
  const [, port] = await server.until(/"port":(\d+),"msg":"listening"/);
  const database = async (): Promise<unknown> => json(await fetchFrom(Number(port), '/api/v1/health'));

  expect(await database()).toMatchObject({ data: { up: true, database: true } });
  await between.stop();
  expect(await database()).toMatchObject({ data: { up: true, database: false } });
  await between.listen(databasePort);
  await expect.poll(database, { timeout: 5000 }).toMatchObject({ data: { up: true, database: true } });

  server.child.kill('SIGTERM');
  expect(await server.ended).toEqual([0, null]);
  await between.stop();
});

test('a database that has fallen silent does not keep it from stopping', async () => {
  const between = await relayTo(options.server);
  const server = start({ ...values, ...real, PANEL_DB_HOST: '127.0.0.1', PANEL_DB_PORT: String(between.address.port) });
  const [, port] = await server.until(/"port":(\d+),"msg":"listening"/);
  expect(await json(await fetchFrom(Number(port), '/api/v1/health'))).toMatchObject({ data: { database: true } });
  between.silence();
  const heard = between.heard('config');
  const leaving = new AbortController();
  const asked = fetchFrom(Number(port), '/mod_mu/func/ping?key=n', { signal: leaving.signal });
  await heard;
  // whoever asked has gone, and the question is still there
  leaving.abort();
  await expect(asked).rejects.toThrow();

  const from = systemClock.now().getTime();
  server.child.kill('SIGTERM');
  expect(await server.ended).toEqual([0, null]);
  expect(systemClock.now().getTime() - from).toBeLessThan(10_000);
  expect(server.output()).toMatch(/"level":40,.*"connections":1,"msg":"the database gave no answer/);
  expect(server.output()).toContain('"msg":"stopped"');
  expect(server.output()).not.toContain('"level":60');
  await between.close();
});

const folder = mkdtempSync(join(tmpdir(), 'panel-main-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

test('only the start for development has a clock that can be moved', async () => {
  const clock = join(folder, 'now');
  writeFileSync(clock, '1956528000\n');
  const moved = start(values, '../dev/main.ts', clock);
  await moved.until(/"time":"2032-01-01T00:00:00\.000Z".*"msg":"listening"/);
  writeFileSync(clock, '1772328600\n');
  moved.child.kill('SIGTERM');
  await moved.until(/"time":"2026-03-01T01:30:00\.000Z".*"msg":"stopped"/);

  // the delivered start is given the same file in every way there is, and keeps the real time
  writeFileSync(clock, '1956528000\n');
  const names = { PANEL_CLOCK: clock, PANEL_CLOCK_FILE: clock, FAKETIME_TIMESTAMP_FILE: clock };
  const normal = start({ ...values, ...names }, 'main.ts', clock);
  const [, time = ''] = await normal.until(/"time":"([^"]+)".*"msg":"listening"/);
  expect(Math.abs(Date.parse(time) - systemClock.now().getTime())).toBeLessThan(60_000);

  const without = start(values, '../dev/main.ts', join(folder, 'none'));
  expect(await without.ended).toEqual([1, null]);
  expect(without.output()).toContain('the file of the clock cannot be read');
});

test('nothing in the delivered program knows the folder of the start for development', () => {
  const programs = globSync('**/*.ts', { cwd: import.meta.dirname }).filter((name) => !name.endsWith('.test.ts'));
  expect(programs).toContain('main.ts');
  for (const name of programs) {
    const text = readFileSync(resolve(import.meta.dirname, name), 'utf8');
    expect([name, /['"][^'"]*\/dev\/|file-clock/.exec(text)?.[0]]).toEqual([name, undefined]);
  }
});
