import { connect } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createHttpServer, listen, stop } from '../server.ts';
import { rawExample } from '../testing/example.ts';
import { testApp } from '../testing/harness.ts';

const { app, services, logged } = testApp({ features: [rawExample] });
let server: Server;
let port: number;

beforeAll(async () => {
  server = createHttpServer(app, services);
  port = await listen(server, { host: '127.0.0.1', port: 0 });
});
afterAll(() => stop(server));

/** Sends these bytes and returns every byte that comes back, so that nothing is tidied up on the way. */
const exchange = (request: string): Promise<string> =>
  new Promise((resolve, reject) => {
    let answer = '';
    const socket = connect(port, '127.0.0.1', () => socket.write(request));
    socket.setEncoding('latin1');
    socket.on('data', (text: string) => {
      answer += text;
    });
    socket.on('end', () => {
      resolve(answer);
    });
    socket.on('error', reject);
  });
const ask = (first: string, body = ''): Promise<string> =>
  exchange(`${first} HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
const withoutDate = (answer: string): string => answer.replace(/\r\nDate: [^\r]*/, '');

test('status, headers and body arrive exactly as the handler wrote them', async () => {
  expect(withoutDate(await ask('GET /mod_mu/nodes/7/info?key=k'))).toBe(
    [
      'HTTP/1.1 200 OK',
      'Content-Type: application/json',
      'ETag: W/"x"',
      'X-Twice: 1',
      'X-Twice: 2',
      'Connection: close',
      'Transfer-Encoding: chunked',
      '',
      '1b',
      '{"ret":1,  "data":"7"}\n',
      '0',
      '',
      '',
    ]
      .join('\r\n')
      .replace('1b', (23).toString(16)),
  );
});

test('a body of any bytes, an unusual status, and no header at all', async () => {
  const answer = withoutDate(await ask('GET /mod_mu/bytes'));
  expect(answer).toBe(
    'HTTP/1.1 299 unknown\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n3\r\n\x00\xff\n\r\n0\r\n\r\n',
  );
});

test('the body of a request reaches the handler as bytes', async () => {
  expect(await ask('POST /mod_mu/echo', 'key=a&key=b')).toContain('\r\nkey=a&key=b\r\n');
});

test('unknown addresses and methods, large bodies and exceptions get the answers of the mount', async () => {
  for (const [first, body, status, text] of [
    ['GET /mod_mu/nothing', '', 404, 'no such address'],
    ['DELETE /mod_mu/bytes', '', 404, 'no such address'],
    ['POST /mod_mu/echo', 'x'.repeat(101), 500, 'broken'],
    ['POST /mod_mu/broken', 'a-secret-value', 500, 'broken'],
  ] as const) {
    const answer = await ask(first, body);
    expect(answer).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
    expect(answer).toContain('\r\nX-Kind: raw\r\n');
    expect(answer).toContain(`\r\n${text}\r\n`);
    expect(answer).not.toMatch(/problem|request-id|cache-control|content-type/i);
  }
  expect(logged()).toContain('cannot store [hidden]');
});

test('the log has the status and the pattern of a raw address', () => {
  expect(logged()).toContain('"route":"/mod_mu/bytes","status":299');
  expect(logged()).toContain('"route":"/mod_mu/nodes/{id}/info","status":200');
});

test('a request that no application can read gets the error format too', async () => {
  const answer = await exchange('GET / HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n');
  expect(answer).toMatch(/^HTTP\/1.1 400 /);
  expect(answer).toContain('"code":"invalid_request"');
});
