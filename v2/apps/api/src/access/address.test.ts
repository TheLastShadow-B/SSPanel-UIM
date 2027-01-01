import { get } from 'node:http';
import { expect, test } from 'vitest';
import { defineRoute } from '../routing/route.ts';
import { createHttpServer, listen, stop } from '../server.ts';
import { testApp, testConfig } from '../testing/harness.ts';
import { z } from 'zod';
import { addressFinder, canonicalAddress, isRange, networkOf, siteOf } from './address.ts';

test('without a trusted server the other end of the connection counts, whatever the header says', () => {
  const addressOf = addressFinder([]);
  expect(addressOf('192.0.2.7', '198.51.100.1')).toBe('192.0.2.7');
  expect(addressOf('::ffff:192.0.2.7', null)).toBe('192.0.2.7');
  expect(addressFinder(['192.0.2.1'])('192.0.2.7', '198.51.100.1')).toBe('192.0.2.7');
});

test('the other end of the connection loses its IPv6 clothes only when it is an IPv4 address', () => {
  const addressOf = addressFinder([]);
  for (const [peer, address] of [
    ['::ffff:198.51.100.123', '198.51.100.123'],
    ['::FFFF:198.51.100.123', '198.51.100.123'],
    ['2001:db8::ffff:198.51.100.123', '2001:db8::ffff:198.51.100.123'],
    ['::ffff:198.51.100.123%eth0', '::ffff:198.51.100.123%eth0'],
    ['2001:db8::1', '2001:db8::1'],
  ] as const) {
    expect(addressOf(peer, null)).toBe(address);
  }
});

test('behind trusted servers the last address that none of them has counts', () => {
  const addressOf = addressFinder(['127.0.0.1', '192.0.2.0/24', '2001:db8:1::/48']);
  expect(addressOf('127.0.0.1', '198.51.100.1')).toBe('198.51.100.1');
  expect(addressOf('::ffff:127.0.0.1', '198.51.100.1')).toBe('198.51.100.1');
  // the first one was written by the sender
  expect(addressOf('127.0.0.1', '203.0.113.9, 198.51.100.1')).toBe('198.51.100.1');
  expect(addressOf('127.0.0.1', '203.0.113.9, 198.51.100.1,192.0.2.44 , 2001:db8:1::5')).toBe('198.51.100.1');
  expect(addressOf('127.0.0.1', '192.0.2.44')).toBe('192.0.2.44');
  expect(addressOf('127.0.0.1', null)).toBe('127.0.0.1');
});

test('an address is returned as it was written, and what is none ends the search', () => {
  const addressOf = addressFinder(['127.0.0.1']);
  const long = '2001:0db8:0000:0000:0000:0000:0000:0010';
  expect(addressOf('127.0.0.1', long)).toBe(long);
  for (const text of ['', 'unknown', '198.51.100.1, unknown', '198.51.100.1:1234', '198.51.100.1,']) {
    expect(addressOf('127.0.0.1', text)).toBe('127.0.0.1');
  }
});

test('the same address has one spelling when two are compared', () => {
  for (const text of ['2001:0DB8:0000::0010', '2001:db8::10', '2001:db8:0:0::0:10', '2001:db8::10%eth0']) {
    expect(canonicalAddress(text)).toBe('2001:db8::10');
  }
  expect(canonicalAddress('::ffff:192.0.2.7')).toBe('192.0.2.7');
  expect(canonicalAddress('192.0.2.7')).toBe('192.0.2.7');
  expect(canonicalAddress('no address')).toBe('no address');
});

test('an IPv6 address that carries an IPv4 address is that IPv4 address', () => {
  for (const text of [
    '::ffff:192.0.2.203',
    '::FFFF:C000:2CB',
    '::ffff:c000:2cb',
    '0:0:0:0:0:ffff:192.0.2.203',
    '0000:0000:0000:0000:0000:ffff:c000:02cb',
    '64:ff9b::192.0.2.203',
    '64:ff9b::c000:2cb',
    '0064:ff9b:0:0:0:0:c000:02cb%eth0',
  ]) {
    expect([text, canonicalAddress(text), networkOf(canonicalAddress(text))]).toEqual([
      text,
      '192.0.2.203',
      '192.0.2.203',
    ]);
  }
  expect(canonicalAddress('::ffff:0:0')).toBe('0.0.0.0');
  // nearly the same, and something else
  for (const text of ['::c000:2cb', '64:ff9b:1::c000:2cb', '::fffe:c000:2cb', '2001:db8::ffff:c000:2cb']) {
    expect(canonicalAddress(text)).toBe(text);
  }
});

test('what one sender can choose addresses from: an IPv4 address, or 64 bits of IPv6', () => {
  for (const [address, network] of [
    ['192.0.2.7', '192.0.2.7'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:db8:0:1::1', '2001:db8:0:1::/64'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:db8:1:2:3:4:5::', '2001:db8:1:2::/64'],
    ['::1', '0:0:0:0::/64'],
    ['::', '0:0:0:0::/64'],
    ['1::', '1:0:0:0::/64'],
    ['no address', 'no address'],
  ] as const) {
    expect([address, networkOf(address)]).toEqual([address, network]);
  }
});

test('the network of 48 bits around an IPv6 address, and never a wider one', () => {
  for (const [address, site] of [
    ['2001:db8:1:2::3', '2001:db8:1::/48'],
    ['2001:db8:1:ffff::3', '2001:db8:1::/48'],
    ['2001:db8:2:2::3', '2001:db8:2::/48'],
    ['2001:db8::3', '2001:db8:0::/48'],
    ['::1', '0:0:0::/48'],
    ['192.0.2.7', undefined],
    ['no address', undefined],
  ] as const) {
    expect([address, siteOf(address)]).toEqual([address, site]);
  }
});

test('a web server in front that the configuration does not name is reported once', async () => {
  const send = async (app: ReturnType<typeof testApp>['app'], header?: string): Promise<void> => {
    await app.request('/nothing', { headers: header === undefined ? {} : { 'x-forwarded-for': header } });
  };
  const warnings = (logged: string): string[] => logged.split('\n').filter((line) => line.includes('"level":40'));
  const blind = testApp({ features: [] });
  await send(blind.app);
  expect(warnings(blind.logged())).toEqual([]);
  for (const header of ['198.51.100.1', '198.51.100.2']) await send(blind.app, header);
  const [warning = '', ...more] = warnings(blind.logged());
  expect(more).toEqual([]);
  expect(warning).toContain('PANEL_TRUSTED_PROXIES is empty');
  expect(blind.logged()).not.toContain('198.51.100');

  const told = testApp({ features: [], config: testConfig({ PANEL_TRUSTED_PROXIES: '127.0.0.1' }) });
  await send(told.app, '198.51.100.1');
  expect(warnings(told.logged())).toEqual([]);
});

test('a range is an address with or without a length, and never everything', () => {
  for (const text of [
    '192.0.2.1',
    '192.0.2.0/24',
    '10.0.0.0/8',
    '2001:db8::/32',
    '::1',
    // the longest and the shortest
    '192.0.2.1/32',
    '10.0.0.0/1',
    '2001:db8::1/128',
    '8000::/1',
  ]) {
    expect(isRange(text), text).toBe(true);
  }
  for (const text of [
    '',
    'example.com',
    '192.0.2.0/33',
    '192.0.2.0/',
    '192.0.2.0/24/1',
    '0.0.0.0/0',
    '::/0',
    '192.0.2.0/x',
    '2001:db8::/129',
    // what JavaScript would take for a number
    '192.0.2.0/ 24',
    '192.0.2.0/24 ',
    '192.0.2.0/+24',
    '192.0.2.0/1e1',
    '192.0.2.0/0x8',
    '192.0.2.0/0008',
  ]) {
    expect(isRange(text), text).toBe(false);
  }
});

test('a list of trusted servers with something else in it is refused, and the reason does not repeat it', () => {
  for (const text of ['panel.example.com', '0.0.0.0/0']) {
    expect(() => addressFinder(['192.0.2.1', text])).toThrow(/^not an address or a range of addresses$/);
  }
});

test('handlers of both kinds are told the address', async () => {
  const route = defineRoute(
    {
      method: 'get',
      path: '/api/v1/address',
      access: 'public',
      summary: 'The address',
      answers: { 200: { description: 'It', schema: z.object({ address: z.string() }) } },
    },
    ({ address }) => ({ status: 200, body: { address } }),
  );
  const nothing = { status: 404, headers: [], body: '' };
  const { app, services } = testApp({
    config: testConfig({ PANEL_TRUSTED_PROXIES: '127.0.0.1' }),
    features: [
      {
        name: 'address',
        routes: [route],
        raw: [
          {
            prefix: '/sub',
            guardedBy: 'nothing: this is a test',
            bodyLimit: 0,
            routes: [
              {
                method: 'get',
                path: '/address',
                handle: ({ address }) => ({ status: 200, headers: [], body: address }),
              },
            ],
            otherwise: () => nothing,
            failure: () => nothing,
          },
        ],
      },
    ],
  });
  const server = createHttpServer(app, services);
  const port = await listen(server, { host: '127.0.0.1', port: 0 });
  const ask = (path: string): Promise<string> =>
    new Promise((resolve, reject) => {
      get({ port, host: '127.0.0.1', path, headers: { 'x-forwarded-for': '198.51.100.1' } }, (answer) => {
        let body = '';
        answer.setEncoding('utf8').on('data', (part: string) => (body += part));
        answer.on('end', () => {
          resolve(body);
        });
      }).on('error', reject);
    });
  try {
    expect(await ask('/api/v1/address')).toBe('{"address":"198.51.100.1"}');
    expect(await ask('/sub/address')).toBe('198.51.100.1');
    // called without a server, as most tests do
    expect(await (await app.request('/sub/address')).text()).toBe('127.0.0.1');
  } finally {
    await stop(server);
  }
});
