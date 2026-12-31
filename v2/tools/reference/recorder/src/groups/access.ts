import type { Dataset } from '@panel/db/tools';
import { host, key, request, rowsOf, type Case, type Json } from '../case.ts';

interface Route {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  /** What the address says after the key. */
  readonly query?: string;
  readonly body?: Json;
}

/** Who gets in and who does not. The same for every route, because the old panel asks before it looks at the route. */
export function access(route: Route, name: (part: string) => string = (part) => part): readonly Case[] {
  const { method, path, query = '', body } = route;
  const send = (given: string, headers: Readonly<Record<string, string>> = {}): NonNullable<Case['request']> => {
    const text = [given, query].filter((part) => part !== '').join('&');
    return request(method, `/mod_mu${path}${text === '' ? '' : `?${text}`}`, {
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  };
  return [
    { name: name('no-key'), about: 'no key', shows: ['key-missing'], request: send('') },
    { name: name('wrong-key'), about: 'a wrong key', shows: ['key-wrong'], request: send('key=wrong') },
    { name: name('key-list'), about: 'the key is a list', shows: ['key-list'], request: send(`key[]=${key}`) },
    {
      name: name('wrong-host'),
      about: 'the right key, sent to another name',
      shows: ['host-wrong'],
      request: send(`key=${key}`, { Host: 'other.example.com' }),
    },
    {
      name: name('webapi-off'),
      about: 'the interface for nodes is switched off',
      shows: ['webapi-off'],
      config: { webAPI: false },
      request: send(`key=${key}`),
    },
    {
      name: name('unknown-address'),
      about: 'checkNodeIp is on, and no node has this address',
      shows: ['node-ip-checked'],
      client: '192.0.2.99',
      request: send(`key=${key}`),
    },
  ];
}

/** Requests that differ from the usual ones in one more way each; one route is enough for them. */
export const moreAccess = (path: string, dataset: Dataset): readonly Case[] => {
  const right = `key=${key}`;
  const get = (query: string, headers: Readonly<Record<string, string>> = {}): NonNullable<Case['request']> =>
    request('GET', `/mod_mu${path}?${query}`, { headers });
  const free = { config: { checkNodeIp: false } };
  return [
    { name: 'key-empty', about: 'the key has no value', shows: ['key-wrong'], request: get('key=') },
    { name: 'key-case', about: 'the key in capitals', shows: ['key-wrong'], request: get(`key=${key.toUpperCase()}`) },
    {
      name: 'key-encoded',
      about: 'the key with a sign written as %2D',
      shows: ['key-right'],
      request: get(`key=${key.replace('-', '%2D')}`),
    },
    {
      name: 'key-last-counts',
      about: 'a wrong key and then the right one',
      shows: ['key-right'],
      request: get(`key=wrong&${right}`),
    },
    {
      name: 'key-first-does-not',
      about: 'the right key and then a wrong one',
      shows: ['key-wrong'],
      request: get(`${right}&key=wrong`),
    },
    {
      name: 'key-markup',
      about: 'a key that is a piece of a web page',
      shows: ['key-wrong'],
      request: get('key=%3Cscript%3Ealert(1)%3C/script%3E'),
    },
    {
      name: 'key-list-unlimited',
      about: 'the key is a list, and requests are not counted',
      shows: ['key-list'],
      config: { enable_rate_limit: false },
      request: get(`key[]=${key}`),
    },
    {
      name: 'host-port',
      about: 'the name with a port',
      shows: ['host-wrong'],
      request: get(right, { Host: `${host}:443` }),
    },
    { name: 'host-capitals', about: 'the name in capitals', request: get(right, { Host: host.toUpperCase() }) },
    {
      name: 'other-url',
      about: 'webAPIUrl is another name, and the request goes there',
      config: { webAPIUrl: 'https://other.example.com' },
      request: get(right, { Host: 'other.example.com' }),
    },
    {
      name: 'address-local',
      about: 'checkNodeIp is on: the machine itself',
      shows: ['node-ip-checked'],
      request: get(right),
    },
    {
      name: 'address-local-6',
      about: 'checkNodeIp is on: the machine itself, IPv6',
      shows: ['node-ip-checked'],
      client: '::1',
      request: get(right),
    },
    {
      name: 'address-node',
      about: 'checkNodeIp is on: the IPv4 address of a node',
      shows: ['node-ip-checked'],
      client: '192.0.2.10',
      request: get(right),
    },
    {
      name: 'address-node-6',
      about: 'checkNodeIp is on: the IPv6 address of a node',
      shows: ['node-ip-checked'],
      client: '2001:db8::10',
      request: get(right),
    },
    {
      name: 'address-node-long',
      about: 'checkNodeIp is on: the IPv6 address of a node, written in full',
      shows: ['node-ip-checked'],
      client: '2001:0db8:0000:0000:0000:0000:0000:0010',
      request: get(right),
    },
    {
      name: 'address-hidden',
      about: 'checkNodeIp is on: the address of a hidden node',
      shows: ['node-ip-checked', 'node-ip-hidden'],
      client: '192.0.2.67',
      request: get(right),
    },
    ...rowsOf(dataset, 'node')
      .filter((node) => Number(node['id']) > 200)
      .flatMap(({ id, type, ipv4, ipv6 }) =>
        [
          ['', ipv4],
          ['-6', ipv6],
        ]
          .filter(([, address]) => !['127.0.0.1', '::1'].includes(address ?? ''))
          .map(([which, address]) => ({
            name: `address-node-${id ?? ''}${which ?? ''}`,
            about: `checkNodeIp is on: the address of a node made from the seed${type === '0' ? ', a hidden one' : ''}`,
            shows: ['node-ip-checked', ...(type === '0' ? ['node-ip-hidden'] : [])],
            client: address ?? '',
            request: get(right),
          })),
      ),
    {
      name: 'address-forwarded',
      about:
        'an address that no node has, and headers that name the address of a node and another host: nothing changes',
      shows: ['node-ip-checked', 'forwarded-headers'],
      client: '192.0.2.99',
      request: get(right, {
        'X-Forwarded-For': '192.0.2.10',
        'X-Forwarded-Host': 'other.example.com',
        'X-Forwarded-Proto': 'http',
        'X-Real-IP': '192.0.2.10',
        Forwarded: 'for=192.0.2.10;host=other.example.com;proto=http',
        'CF-Connecting-IP': '192.0.2.10',
        'True-Client-IP': '192.0.2.10',
      }),
    },
    {
      name: 'address-and-key-wrong',
      about: 'an address that no node has and a wrong key: the key is looked at first',
      shows: ['key-wrong', 'key-and-address-wrong'],
      client: '192.0.2.99',
      request: get('key=wrong'),
    },
    {
      name: 'address-free',
      about: 'checkNodeIp is off: an address that no node has',
      shows: ['node-ip-free'],
      ...free,
      client: '192.0.2.99',
      request: get(right),
    },
    {
      name: 'address-free-node',
      about: 'checkNodeIp is off: the address of a node',
      shows: ['node-ip-free'],
      ...free,
      client: '192.0.2.10',
      request: get(right),
    },

    {
      name: 'limit-reached',
      about: '120 requests from one address in a minute',
      shows: ['limit'],
      counts: true,
      times: 120,
      request: get(right),
    },
    { name: 'limit-passed', about: 'one more', shows: ['limit'], counts: true, follows: true, request: get(right) },
    {
      name: 'limit-wrong-key',
      about: 'one more, with a wrong key',
      shows: ['limit'],
      counts: true,
      follows: true,
      request: get('key=wrong'),
    },
    {
      name: 'limit-no-key',
      about: 'one more, without a key',
      shows: ['limit'],
      counts: true,
      follows: true,
      request: get('x=1'),
    },
    {
      name: 'limit-other-address',
      about: 'one from another address',
      shows: ['limit'],
      counts: true,
      follows: true,
      client: '192.0.2.10',
      request: get(right),
    },
    {
      name: 'limit-wrong-counts',
      about: 'requests with a wrong key are counted as well',
      shows: ['limit'],
      counts: true,
      config: { rate_limit_webapi_ip: 3 },
      times: 3,
      request: get('key=wrong'),
    },
    {
      name: 'limit-wrong-counted',
      about: 'so a right one is refused after them',
      shows: ['limit'],
      counts: true,
      follows: true,
      request: get(right),
    },
    {
      name: 'limit-of-key',
      about: 'as many requests as one key may send in a minute, here 3',
      shows: ['limit'],
      counts: true,
      config: { rate_limit_webapi: 3 },
      times: 3,
      request: get(right),
    },
    {
      name: 'limit-of-key-passed',
      about: 'one more with this key, from another address',
      shows: ['limit'],
      counts: true,
      follows: true,
      client: '192.0.2.10',
      request: get(right),
    },
    {
      name: 'limit-off',
      about: 'requests are not counted',
      shows: ['limit'],
      counts: true,
      config: { enable_rate_limit: false, rate_limit_webapi_ip: 1 },
      times: 3,
      request: get(right),
    },
  ];
};
