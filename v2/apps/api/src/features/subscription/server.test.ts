import { pbkdf2Sync } from 'node:crypto';
import { connect } from 'node:net';
import type { Server } from 'node:http';
import { testDatabase } from '@panel/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createHttpServer, listen, stop } from '../../server.ts';
import { watched } from '../../testing/database.ts';
import { testApp, testRedis } from '../../testing/harness.ts';
import { nodeApi } from '../node-api/index.ts';
import { subscriptionMount } from './mount.ts';
import { addCustomer, addNode, setSetting } from './testing.ts';

// What a request leaves behind can only be seen with a server that is listening.

const { database } = await testDatabase();
const db = database.unit();
await addCustomer(db, 7);
await addNode(db, 'One', { server: 'node.example.com' });
await setSetting(db, 'enable_rate_limit', '0');

/** Whether a file takes as long as one of some hundred nodes, in which the program can do nothing else. */
let isLong = false;
let written = 0;
const subscription = {
  name: 'subscription',
  raw: [
    subscriptionMount([
      {
        name: 'plain',
        contentType: 'text/x-plain',
        write: () => {
          if (isLong) pbkdf2Sync('made up', 'made up', 20_000, 32, 'sha256');
          written++;
          return 'the file';
        },
      },
    ]),
  ],
};

const asked: string[] = [];
let answered: (what: string) => Promise<void> | void = () => undefined;
const { app, services, logged } = testApp({
  features: [nodeApi, subscription],
  redis: await testRedis(),
  database: watched(database, { sent: (what) => void asked.push(what), answered: (what) => answered(what) }),
});
const times = (what: string): number => asked.filter((one) => one === what).length;
let server: Server;
let port: number;

beforeAll(async () => {
  server = createHttpServer(app, services);
  port = await listen(server, { host: '127.0.0.1', port: 0 });
});
afterAll(() => stop(server));

let errors: unknown[] = [];
beforeEach(() => {
  errors = [];
  for (const way of ['error', 'warn', 'info', 'log'] as const) {
    vi.spyOn(console, way).mockImplementation((...said: unknown[]) => void errors.push(said));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

const heading = (method: string, path: string): string =>
  `${method} ${path} HTTP/1.1\r\nHost: panel.example.com\r\nConnection: close\r\n\r\n`;
/** Every byte of the answer but the date, in Latin-1. */
const exchange = (method: string, path: string): Promise<string> =>
  new Promise((resolve, reject) => {
    let answer = '';
    const socket = connect(port, '127.0.0.1', () => socket.write(heading(method, path)));
    socket.setEncoding('latin1');
    socket.on('data', (text: string) => {
      answer += text;
    });
    socket.on('end', () => {
      resolve(answer.replace(/\r\nDate: [^\r]*/, ''));
    });
    socket.on('error', reject);
  });

const key = encodeURIComponent('the node key of the tests');
test.each([
  ['/sub/token-7/plain', 200, '/sub/{token}/{format}'],
  ['/sub/token-8/plain', 200, '/sub/{token}/{format}'],
  ['/sub/token-7', 404, '/sub/*'],
  [`/mod_mu/nodes/1/info?key=${key}`, 200, '/mod_mu/nodes/{id}/info'],
  ['/mod_mu/nodes/1/info?key=wrong', 401, '/mod_mu/nodes/{id}/info'],
  ['/mod_mu/nothing', 404, '/mod_mu/*'],
])('HEAD %s gets the headers of GET, and leaves one line in the log', async (path, status, route) => {
  const [headers] = (await exchange('GET', path)).split('\r\n\r\n');
  const before = logged().length;
  const answer = await exchange('HEAD', path);
  expect(answer).toBe(`${headers ?? ''}\r\n\r\n`.replace('Transfer-Encoding: chunked\r\n', ''));
  expect(answer).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
  await expect.poll(() => logged().length).toBeGreaterThan(before);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const lines = logged().slice(before).trim().split('\n');
  expect(lines.map((line): unknown => JSON.parse(line))).toEqual([
    expect.objectContaining({ msg: 'request', method: 'HEAD', route, status }),
  ]);
  expect(errors).toEqual([]);
});

test('apps that close the connection leave the line, and the next one is not kept waiting', async () => {
  const held: (() => void)[] = [];
  answered = (what) => (what === 'Select node' ? new Promise((go) => void held.push(go)) : undefined);
  const [nodes, links] = [times('Select node'), times('Select link')];
  const first = [exchange('GET', '/sub/token-7/plain'), exchange('GET', '/sub/token-7/plain')];
  await expect.poll(() => held.length).toBe(2);
  const sockets = Array.from({ length: 20 }, () => {
    const socket = connect(port, '127.0.0.1', () => socket.write(heading('GET', '/sub/token-7/plain')));
    return socket.on('error', () => undefined);
  });
  await expect.poll(() => times('Select link') - links).toBe(22);
  const before = logged().length;
  for (const socket of sockets) socket.destroy();
  const left = (): number => logged().slice(before).split('"status":499').length - 1;
  await expect.poll(left).toBe(20);
  const next = exchange('GET', '/sub/token-7/plain');
  answered = () => undefined;
  for (const go of held) go();
  for (const answer of await Promise.all([...first, next])) expect(answer).toMatch(/^HTTP\/1.1 200 /);
  expect(times('Select node') - nodes).toBe(3);
  expect(errors).toEqual([]);
});

test('while many files are made, everybody else is answered between two of them', async () => {
  isLong = true;
  written = 0;
  const apps = Array.from({ length: 60 }, () => exchange('GET', '/sub/token-7/plain'));
  await expect.poll(() => written, { interval: 1 }).toBeGreaterThan(0);
  // the server takes one new connection in each round of the program
  const pages = Array.from({ length: 30 }, () => exchange('GET', '/sub/token-7'));
  for (const page of await Promise.all(pages)) expect(page).toMatch(/^HTTP\/1.1 404 /);
  const before = written;
  for (const answer of await Promise.all(apps)) expect(answer).toMatch(/^HTTP\/1.1 200 /);
  isLong = false;
  expect(before).toBeLessThan(15);
  expect(written).toBe(60);
});
