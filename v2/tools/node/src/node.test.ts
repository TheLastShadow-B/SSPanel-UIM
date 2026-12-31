import { createServer, type IncomingHttpHeaders } from 'node:http';
import { text } from 'node:stream/consumers';
import { afterAll, beforeEach, expect, test } from 'vitest';
import type { Exchange } from './client.ts';
import { runNodes } from './node.ts';

interface Received {
  readonly method: string;
  readonly path: string;
  readonly query: Record<string, string>;
  readonly headers: IncomingHttpHeaders;
  readonly body: unknown;
}

// A panel with the least that a node needs.
const received: Received[] = [];
const etags: Readonly<Record<string, string>> = { info: 'W/"1"', users: 'W/"2"', detect_rules: 'W/"3"' };
const data: Readonly<Record<string, unknown>> = {
  info: { sort: 14, server: 'node1.example.com' },
  users: Array.from({ length: 20 }, (_, i) => ({ id: i + 1, uuid: 'x' })),
  detect_rules: [{ id: 7, regex: 'x' }],
  'tcp-probe': { enabled: true, config_hash: 'h', attempts: 10, timeout_ms: 2000, targets: [{ id: 3 }, { id: 4 }] },
};
const server = createServer((request, response) => {
  void text(request).then((body) => {
    const { pathname, searchParams } = new URL(request.url ?? '', 'http://panel.example.com');
    const { method = '', headers } = request;
    const query = Object.fromEntries(searchParams);
    received.push({ method, path: pathname, query, headers, body: body === '' ? undefined : JSON.parse(body) });
    const name = pathname.split('/').at(-1) ?? '';
    const etag = method === 'GET' ? etags[name] : undefined;
    if (query['key'] !== 'k') response.writeHead(401).end('{"ret":0,"msg":"Invalid request."}');
    else if (etag !== undefined && headers['if-none-match'] === etag) response.writeHead(304).end();
    else response.writeHead(200, etag === undefined ? {} : { etag }).end(JSON.stringify({ ret: 1, data: data[name] }));
  });
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const listening = server.address();
const url = `http://127.0.0.1:${typeof listening === 'object' ? listening?.port : ''}`;
afterAll(() => server.close());
beforeEach(() => {
  received.length = 0;
});

async function run(more: { key?: string; seed?: number; nodes?: number[]; cycles?: number } = {}) {
  const said: Exchange[] = [];
  const { key = 'k', seed = 1, nodes = [1], cycles = 1 } = more;
  const good = await runNodes({
    panel: { url, key, host: 'panel.example.com' },
    nodes,
    cycles,
    seed,
    now: () => new Date('2026-03-01T01:30:00.900Z'),
    report: (exchange) => said.push(exchange),
  });
  return { good, said };
}

test('it reads, then reports, and reads again with the ETag it was given', async () => {
  const { good, said } = await run({ cycles: 2 });
  expect(good).toBe(true);
  const cycle = [
    'GET /mod_mu/nodes/1/info',
    'GET /mod_mu/users',
    'GET /mod_mu/func/detect_rules',
    'POST /mod_mu/users/traffic',
    'POST /mod_mu/users/aliveip',
    'POST /mod_mu/users/detectlog',
    'GET /mod_mu/nodes/1/tcp-probe',
    'POST /mod_mu/nodes/1/tcp-probe',
  ];
  expect(received.map(({ method, path }) => `${method} ${path}`)).toEqual([...cycle, ...cycle]);
  expect(said.map(({ status }) => status)).toEqual([
    ...Array.from({ length: 8 }, () => 200),
    ...[304, 304, 304],
    ...Array.from({ length: 5 }, () => 200),
  ]);
  expect(received.map(({ headers }) => headers['if-none-match']).filter((etag) => etag !== undefined)).toEqual([
    ...['', '', ''],
    ...Object.values(etags),
  ]);
  for (const { headers, query } of received) {
    expect(headers.host).toBe('panel.example.com');
    expect(query).toMatchObject({ key: 'k', muKey: 'k' });
  }
  expect(received[1]?.query['node_id']).toBe('1');
});

test('what it reports has the form that the panel expects', async () => {
  await run();
  const body = (end: string): unknown =>
    received.find(({ method, path }) => method === 'POST' && path.endsWith(end))?.body;
  const whole: unknown = expect.any(Number);
  const address: unknown = expect.stringMatching(/^(198\.51\.100|203\.0\.113)\.\d+$|^2001:db8::/);
  const holding = (row: object): unknown => expect.arrayContaining([row]);
  expect(body('/traffic')).toEqual({ data: holding({ user_id: whole, u: whole, d: whole }) });
  expect(body('/aliveip')).toEqual({ data: holding({ user_id: whole, ip: address }) });
  expect(body('/detectlog')).toEqual({ data: holding({ list_id: 7, user_id: whole }) });
  expect(body('/tcp-probe')).toMatchObject({
    config_hash: 'h',
    measured_at: 1_772_328_600,
    results: [
      { target_id: 3, samples: { length: 10 } },
      { target_id: 4, samples: { length: 10 } },
    ],
  });
});

test('the same seed gives the same reports, another seed others, and each node its own', async () => {
  const bodies = async (seed: number, nodes = [1]): Promise<string[]> => {
    received.length = 0;
    await run({ seed, nodes });
    return received
      .filter(({ path }) => path.endsWith('/traffic'))
      .map(({ body }) => JSON.stringify(body))
      .sort();
  };
  const first = await bodies(1);
  expect(await bodies(1)).toEqual(first);
  expect(await bodies(2)).not.toEqual(first);
  const three = await bodies(1, [1, 2, 3]);
  expect(three).toEqual(expect.arrayContaining(first));
  expect(new Set(three).size).toBe(3);
});

test('a refusal is reported with its reason, and nothing more is sent', async () => {
  const { good, said } = await run({ key: 'wrong' });
  expect(good).toBe(false);
  expect(said).toMatchObject([{ status: 401, failure: 'the panel refused: Invalid request.' }]);
});
