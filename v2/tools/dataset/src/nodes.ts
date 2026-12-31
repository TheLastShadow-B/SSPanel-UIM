import { secret } from './canaries.ts';
import { oddNames } from './names.ts';
import type { Random } from './random.ts';
import type { Row, Values } from './table.ts';

const gib = 1024n ** 3n;

/** An ordinary node: level 1, group 1, Trojan, used traffic counts once. */
export const ordinaryNode = (id: number): Row<'node'> => ({
  id: String(id),
  name: `Node ${id}`,
  type: '1',
  server: `node-${id}.example.com`,
  custom_config: '{}',
  sort: '14',
  traffic_rate: '1.00',
  is_dynamic_rate: '0',
  dynamic_rate_type: '0',
  dynamic_rate_config: '{}',
  node_class: '1',
  node_speedlimit: '0',
  node_bandwidth: String(500n * gib),
  node_bandwidth_limit: '0',
  bandwidthlimit_resetday: '0',
  node_heartbeat: '0',
  online_user: '0',
  ipv4: '127.0.0.1',
  ipv6: '::1',
  node_group: '1',
  online: '1',
  gfw_block: '0',
  password: secret.nodePassword(id),
  country: '',
});

const config = (value: object): Values<'node'> => ({ custom_config: JSON.stringify(value) });
const reality = (id: number, more: object = {}): object => ({
  offset_port_user: '443',
  offset_port_node: '8443',
  network: 'tcp',
  security: 'reality',
  flow: 'xtls-rprx-vision',
  host: 'www.example.com',
  'reality-opts': {
    dest: 'www.example.com:443',
    server_names: ['www.example.com', 'example.com'],
    private_key: secret.realityKey(id),
    short_ids: ['', '0123abcd'],
    ...more,
  },
});
const shadowsocks2022 = (method: string, id: number, length: 16 | 32): Values<'node'> => ({
  sort: '1',
  ...config({ offset_port_node: 8388, method, server_key: secret.serverKey(id, length), udp: true, uot: false }),
});

/** The rate moves between these two during the day. */
const rates = { max_rate: 2.5, max_rate_time: 22, min_rate: 0.5, min_rate_time: 4 };
/** Another pair of hours and of rates, so that no rule fits only the one above. */
const others = { max_rate: 3.2, max_rate_time: 20, min_rate: 0.35, min_rate_time: 7 };
const dynamic = (type: 0 | 1 | 2, value: object | string): Values<'node'> => ({
  is_dynamic_rate: '1',
  dynamic_rate_type: String(type),
  dynamic_rate_config: typeof value === 'string' ? value : JSON.stringify(value),
});

/**
 * The nodes that are in every dataset, by number. A number is never used again for another node: the recordings
 * refer to it. Texts that are not written as an object are there for how they are written.
 */
const written: readonly (readonly [id: number, name: string, values?: Values<'node'>])[] = [
  // one of each kind
  [1, 'Shadowsocks', { sort: '0', ...config({ plugin: 'obfs', plugin_option: { mode: 'tls', host: 'example.com' } }) }],
  [2, 'Shadowsocks 2022', { sort: '1' }],
  [3, 'TUIC', { sort: '2', ...config({ offset_port_user: 443, host: 'www.example.com', congestion_control: 'bbr' }) }],
  [4, 'WireGuard', { sort: '3' }],
  [
    5,
    'VMess over WebSocket',
    {
      sort: '11',
      ipv4: '192.0.2.10',
      ipv6: '2001:db8::10',
      node_speedlimit: '1000',
      country: 'JP',
      ...config({
        offset_port_user: '443',
        offset_port_node: '10443',
        network: 'ws',
        security: 'tls',
        host: 'www.example.com',
        'ws-opts': { path: '/live/', headers: { Host: 'www.example.com' } },
      }),
    },
  ],
  [6, 'VLESS with TLS', { sort: '12', ...config({ network: 'tcp', security: 'tls', host: 'www.example.com' }) }],
  [7, 'Trojan', { sort: '14', ...config({ offset_port_node: '443', host: 'www.example.com', allow_insecure: '0' }) }],
  [
    8,
    'Hysteria 2',
    {
      sort: '15',
      ...config({
        offset_port_node: 443,
        host: 'www.example.com',
        Hy2Opts: {
          up_mbps: 100,
          down_mbps: 500,
          obfs: 'salamander',
          obfs_password: secret.obfs(8),
          hop_ports: '20000-20100',
        },
      }),
    },
  ],

  // REALITY, on VLESS and where it does not belong
  [11, 'REALITY', { sort: '12', ...config(reality(11)) }],
  [12, 'REALITY without its options', { sort: '12', ...config({ security: 'reality', host: 'www.example.com' }) }],
  [13, 'REALITY with its own lowest version', { sort: '12', ...config(reality(13, { min_client_ver: '25.1.1' })) }],
  [14, 'REALITY with an empty lowest version', { sort: '12', ...config(reality(14, { min_client_ver: null })) }],
  [15, 'REALITY, options are a text', { sort: '12', ...config({ security: 'reality', 'reality-opts': 'none' }) }],
  [16, 'REALITY, options are empty', { sort: '12', custom_config: '{"security":"reality","reality-opts":{}}' }],
  [17, 'REALITY options, but TLS', { sort: '12', ...config({ ...reality(17), security: 'tls' }) }],
  [18, 'Trojan that says REALITY', { sort: '14', ...config(reality(18)) }],

  // Shadowsocks 2022
  [21, 'SS2022 aes-128', shadowsocks2022('2022-blake3-aes-128-gcm', 21, 16)],
  [22, 'SS2022 aes-256', shadowsocks2022('2022-blake3-aes-256-gcm', 22, 32)],
  [23, 'SS2022 chacha8', shadowsocks2022('2022-blake3-chacha8-poly1305', 23, 32)],
  [24, 'SS2022 chacha12', shadowsocks2022('2022-blake3-chacha12-poly1305', 24, 32)],
  [25, 'SS2022 chacha20', shadowsocks2022('2022-blake3-chacha20-poly1305', 25, 32)],
  [26, 'SS2022 with an old method: no key can be made', { sort: '1', ...config({ method: 'aes-128-gcm' }) }],
  [27, 'SS2022, method is empty', { sort: '1', ...config({ method: '' }) }],
  [28, 'SS2022, method is null', { sort: '1', ...config({ method: null }) }],
  [29, 'SS2022, method is a number', { sort: '1', ...config({ method: 2022 }) }],
  [30, 'SS2022, settings are a number', { sort: '1', custom_config: '2022' }],

  // what can stand in the settings of a node
  [31, 'settings: empty list', { custom_config: '[]' }],
  [32, 'settings: null', { custom_config: 'null' }],
  [33, 'settings: a number', { custom_config: '123' }],
  [34, 'settings: a text', { custom_config: '"text"' }],
  [35, 'settings: true', { custom_config: 'true' }],
  // the database refuses what is no JSON at all, but its own idea of JSON is wider than PHP's
  [36, 'settings: broken for PHP, whole for the database', { custom_config: '{"offset_port_user":443.}' }],
  [37, 'settings: nested', config({ a: { b: { c: { d: [1, [2, [3, { e: null }]]] } } }, f: [true, false, null] })],
  [38, 'settings: empty lists and maps', { custom_config: '{"map":{},"list":[],"in":[{},[],{"map":{},"list":[]}]}' }],
  [
    39,
    'settings: numbers',
    {
      custom_config:
        '{"one":1.0,"hundred":100.00,"zero":0.0,"minus":-0.0,"thousand":1e3,"tenth":0.1,"tenths":1.10,"small":0.00001,"tiny":1e-7,"big":1e22,"largest":9223372036854775807,"larger":9223372036854775808,"digits":0.30000000000000004}',
    },
  ],
  [
    40,
    'settings: characters',
    {
      custom_config: String.raw`{"path":"/a/b","written":"\/a\/b","quotes":"it's \"so\"","tag":"<a & b>","back":"\\ \b\f\n\r\t","中文":"名字 🐰","as code":"\u4e2d\ud83d\udc30","low":"\u0000\u001f"}`,
    },
  ],
  [41, 'settings: keys that are numbers in order', { custom_config: '{"0":"a","1":"b"}' }],
  [42, 'settings: keys that are numbers', { custom_config: '{"1":"a","2":"b","07":"c","-3":"d"}' }],
  [43, 'settings: an empty key, and one twice', { custom_config: '{"":1,"a":1,"b":2,"a":3}' }],
  [44, 'settings: a number too large for PHP', { custom_config: '{"a":1e999}' }],
  [45, 'VLESS, settings are a list', { sort: '12', custom_config: '["a","b"]' }],
  [46, 'VLESS, settings are a number', { sort: '12', custom_config: '123' }],
  [47, 'VLESS, settings are empty', { sort: '12' }],
  [48, 'VLESS, switches written by hand', { sort: '12', custom_config: '{"enable_reality":false,"enable_vless":0}' }],
  [49, 'VLESS, security is a list', { sort: '12', custom_config: '{"security":["reality"],"reality-opts":{}}' }],

  // who may use it
  [51, 'hidden', { type: '0' }],
  [52, 'over its bandwidth', { node_bandwidth: String(101n * gib), node_bandwidth_limit: String(100n * gib) }],
  [53, 'exactly at its bandwidth', { node_bandwidth: String(100n * gib), node_bandwidth_limit: String(100n * gib) }],
  [54, 'one byte left', { node_bandwidth: String(100n * gib - 1n), node_bandwidth_limit: String(100n * gib) }],
  [55, 'level 0, group 0', { node_class: '0', node_group: '0' }],
  [56, 'level 0, group 1', { node_class: '0' }],
  [57, 'level 1, group 0', { node_group: '0' }],
  [58, 'level 2, group 1', { node_class: '2' }],
  [59, 'level 1, group 2', { node_group: '2' }],
  [60, 'highest level, group 0', { node_class: '65535', node_group: '0' }],
  [61, 'group 9: which addresses count', { node_group: '9' }],
  [62, 'level that nobody has', { node_class: '9', node_group: '3' }],
  [
    63,
    'large numbers',
    {
      node_speedlimit: '65535',
      node_bandwidth: '9223372036854775807',
      node_bandwidth_limit: '18446744073709551615',
      bandwidthlimit_resetday: '31',
      node_heartbeat: '4294967295',
      online_user: '4294967295',
    },
  ],
  [64, 'address is IPv6', { server: '2001:db8::64', ipv6: '2001:db8::64', country: 'HK' }],
  [65, 'address has a port and quotes', { server: '192.0.2.65;port=443#"名"/a', ipv4: '192.0.2.65' }],
  [66, 'address is empty', { server: '' }],
  [67, 'hidden, with an address of its own', { type: '0', ipv4: '192.0.2.67' }],
  [68, 'type 2, which nobody knows', { type: '2' }],
  [69, 'kind 99, which nobody knows', { sort: '99' }],

  // how the traffic counts
  [71, 'rate 0', { traffic_rate: '0.00' }],
  [72, 'rate 0.5', { traffic_rate: '0.50' }],
  [73, 'rate 1.33', { traffic_rate: '1.33' }],
  [74, 'highest rate', { traffic_rate: '999.99' }],
  [75, 'rate moves in a curve', { ...dynamic(0, rates), traffic_rate: '3.00' }],
  [76, 'rate moves in a line', { ...dynamic(1, rates), traffic_rate: '3.00' }],
  [77, 'rate moves, type unknown', dynamic(2, rates)],
  [78, 'rate moves, both hours are the same', dynamic(1, { ...rates, min_rate_time: 22 })],
  [79, 'rate moves, both rates are the same', dynamic(1, { ...rates, min_rate: 2.5 })],
  [80, 'rate moves, hours the wrong way round', dynamic(1, { ...rates, max_rate_time: 4, min_rate_time: 22 })],
  [81, 'rate moves, too high', dynamic(1, { ...rates, max_rate: 1000 })],
  [82, 'rate moves, settings are empty', dynamic(0, '')],
  [83, 'rate moves, settings are an empty map', dynamic(0, '{}')],
  [84, 'rate moves, settings are broken', dynamic(1, '{"max_rate":')],
  [85, 'rate moves, settings are a number', dynamic(1, '5')],
  [
    86,
    'rate moves, numbers are texts',
    dynamic(1, { max_rate: '2.5', max_rate_time: '22', min_rate: '0.5', min_rate_time: '4' }),
  ],
  [87, 'rate moves, from 0 to 24', dynamic(0, { ...rates, max_rate_time: 24, min_rate_time: 0 })],
  [88, 'rate moves, settings are a list', dynamic(0, '[1]')],
  [89, 'rate moves, as high as is allowed', dynamic(1, { ...rates, max_rate: 999 })],
  [90, 'rate moves, below 0', dynamic(1, { ...rates, min_rate: -0.5 })],
  [91, 'rate moves, an hour above 24', dynamic(1, { ...rates, max_rate_time: 25 })],
  [92, 'rate moves, an hour below 0', dynamic(1, { ...rates, min_rate_time: -1 })],
  [93, 'rate moves, the lowest is above the highest', dynamic(0, { ...rates, min_rate: 3.5 })],
  [94, 'rate moves, hours with decimals', dynamic(1, { ...rates, max_rate_time: 22.7, min_rate_time: 4.7 })],
  [95, 'rate moves in a curve, other hours', dynamic(0, others)],
  [96, 'rate moves in a line, other hours', dynamic(1, others)],
];

/** From here on, one node for each odd name. Their kinds take turns, so that every kind has some. */
export const firstOfNames = 101;
export const firstSeeded = 201;

const named = oddNames.map((name, index): readonly [number, string, Values<'node'>] => {
  const kinds = [
    { sort: '14', ...config({ offset_port_node: 443, host: 'www.example.com' }) },
    { sort: '12', ...config(reality(firstOfNames + index)) },
    { sort: '0' },
    { sort: '15', ...config({ offset_port_node: 443, host: 'www.example.com' }) },
  ];
  return [firstOfNames + index, name, { node_group: '0', ...kinds[index % kinds.length] }];
});

function seeded(id: number, random: Random): Row<'node'> {
  const port = random.whole(1024, 65_535);
  const host = `${random.pick(['www', 'cdn', 'static'])}.example.com`;
  const [sort, value] = random.pick([
    ['0', {}],
    ['1', { offset_port_node: port, method: '2022-blake3-aes-256-gcm', server_key: secret.serverKey(id % 1000, 32) }],
    ['2', { offset_port_user: port, host }],
    [
      '11',
      {
        offset_port_user: String(port),
        network: 'grpc',
        security: 'tls',
        host,
        'grpc-opts': { 'grpc-service-name': 'g' },
      },
    ],
    ['12', reality(id)],
    ['14', { offset_port_node: port, host }],
    [
      '15',
      { offset_port_node: port, host, Hy2Opts: { up_mbps: random.whole(0, 1000), down_mbps: random.whole(0, 1000) } },
    ],
  ]);
  const low = random.whole(0, 11);
  const limit = BigInt(random.pick([0, 0, 0, 1024, 4096])) * gib;
  return {
    ...ordinaryNode(id),
    name: `${random.pick(['香港', '東京', 'Singapore', '首尔', 'Los Angeles'])} ${id}`,
    ...config(value),
    sort,
    traffic_rate: `${random.whole(0, 3)}.${String(random.whole(0, 99)).padStart(2, '0')}`,
    ...(random.percent(30) &&
      dynamic(random.pick([0, 1]), {
        max_rate: random.whole(100, 500) / 100,
        max_rate_time: random.whole(12, 23),
        min_rate: random.whole(0, 99) / 100,
        min_rate_time: low,
      })),
    node_class: String(random.pick([0, 1, 1, 2])),
    node_speedlimit: String(random.pick([0, 0, 100, 1000])),
    node_bandwidth: String(random.bytes()),
    node_bandwidth_limit: String(limit),
    bandwidthlimit_resetday: String(random.whole(0, 28)),
    node_group: String(random.pick([0, 1, 1, 2, 3])),
    country: random.pick(['', 'HK', 'JP', 'SG', 'KR', 'US']),
  };
}

/**
 * Hides some of the nodes from the seed and gives some an address of their own. With every seed at least one is hidden
 * and has an address, and at least one other has an address and is not hidden.
 */
function withAddresses(rows: readonly Row<'node'>[], random: Random): readonly Row<'node'>[] {
  if (rows.length < 2) return rows;
  const [hiddenOne, shownOne] = random.twoOf(rows.length);
  return rows.map((row, index) => {
    const hidden = random.percent(20);
    const addressed = random.percent(30);
    const id = Number(row.id);
    const v4: Values<'node'> = { ipv4: `192.0.2.${id % 256}` };
    const v6: Values<'node'> = { ipv6: `2001:db8::${id.toString(16)}` };
    return {
      ...row,
      ...((index === hiddenOne || (hidden && index !== shownOne)) && { type: '0' }),
      ...((index === hiddenOne || index === shownOne || addressed) && random.pick([v4, v6, { ...v4, ...v6 }])),
    };
  });
}

/** `more` is for what was added later, so that the rest of a node from the seed stays as it was. */
export function nodes(random: Random, count: number, more: Random): readonly Row<'node'>[] {
  const byHand = [...written, ...named].map(([id, name, values]) => ({ ...ordinaryNode(id), name, ...values }));
  const fromSeed = Array.from({ length: count }, (_, index) => seeded(firstSeeded + index, random));
  return [...byHand, ...withAddresses(fromSeed, more)];
}
