import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { Agent } from 'node:http';
import { resolve } from 'node:path';
import { json } from 'node:stream/consumers';
import { testDatabase } from '@panel/db/testing';
import { afterEach, expect, test } from 'vitest';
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
function start(environment: Record<string, string>) {
  const child = spawn(process.execPath, [resolve(import.meta.dirname, 'main.ts')], {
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
  const response = await fetchFrom(Number(port), '/api/v1/health?key=x', agent);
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
