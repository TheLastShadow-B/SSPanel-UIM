import { moment } from '@panel/dataset';
import { madeUpHistory, minutesBetween } from './histories.ts';
import type { Row, Tables } from './rows.ts';

// What the check adds to the made-up data: a row for every case that the data lacks. Each node says in its name what it
// is there for.

/** Every secret that is made up here holds this text, which is one of the canaries of the data. */
const canary = 'canary-config-of-the-nodes-check';
/** The same where JSON should be. It is short, because the parser repeats only 20 characters in its message. */
export const brokenText = 'canary-config-round';

const alive = String(moment - 20);
const config = (value: object): Row => ({ custom_config: JSON.stringify(value) });
const checkedIn = (secondsAgo: number): Row => ({ node_heartbeat: String(moment - secondsAgo) });
/** Measured by a group of its own. */
const measured = { node_heartbeat: alive };
/** A rate that is set to move, or not, with these settings. */
const moving = (settings: string, isMoving = true, type = '0'): Row => ({
  is_dynamic_rate: isMoving ? '1' : '0',
  dynamic_rate_type: type,
  dynamic_rate_config: settings,
});
const movesBy = (max_rate: unknown, max_rate_time: unknown, min_rate: unknown, min_rate_time: unknown): string =>
  JSON.stringify({ max_rate, max_rate_time, min_rate, min_rate_time });

/** Settings that the subscriptions or the program on the node read, each with a value of its own. */
const known = {
  offset_port_user: '443',
  offset_port_node: 8443,
  host: 'www.example.com',
  sni: 'sni.example.com',
  servicename: 'service.example.com',
  path: '/live?ed=2048',
  network: 'ws',
  'ws-opts': { path: '/live', headers: { Host: 'www.example.com' } },
  ws_opts: { path: '/live', headers: { Host: 'www.example.com' } },
  'grpc-opts': { 'grpc-service-name': 'g', serviceName: 'g' },
  grpc_opts: { 'grpc-service-name': 'g', serviceName: 'g' },
  security: 'reality',
  tls: true,
  method: '2022-blake3-aes-128-gcm',
  encryption: 'none',
  flow: 'xtls-rprx-vision',
  fingerprint: 'chrome',
  allow_insecure: '0',
  verify_cert: 1,
  enable_vless: '1',
  enable_xtls: false,
  enable_reality: null,
  'reality-opts': {
    dest: 'www.example.com:443',
    proxy_protocol_ver: 0,
    server_names: ['www.example.com', ''],
    public_key: 'a-public-key',
    min_client_ver: '25.1.1',
    max_client_ver: null,
    max_time_diff: 60_000,
    short_ids: ['', '0123abcd'],
  },
  udp: true,
  uot: 0,
  congestion_control: 'bbr',
  obfs: 'salamander',
  plugin: 'obfs',
  plugin_option: { mode: 'tls', host: 'example.com' },
  'plugin-opts': { mode: 'tls', host: 'example.com' },
  Hy2Opts: {
    up_mbps: 100.5,
    down_mbps: '500',
    obfs: 'salamander',
    obfs_min_packet_size: 100,
    obfs_max_packet_size: 1200,
    hop_ports: '20000-20100',
    hop_interval: 30,
    masquerade: {
      type: 'proxy',
      // the one address of which the host is shown
      url: `https://www.example.com:8443/${canary}?token=${canary}`,
      rewrite_host: true,
      insecure: false,
      dir: '/srv/www',
      status_code: 404,
    },
  },
};

const secretEverywhere = {
  server_key: canary,
  password: canary,
  Host: canary,
  HOST: [canary],
  header: { type: 'http', request: { headers: { Authorization: [canary] } } },
  'h2-opts': { host: [canary], path: canary },
  h2_opts: { path: canary },
  'http-opts': { headers: { Cookie: canary } },
  http_opts: canary,
  unknown: { host: canary, path: [canary, { deep: canary }] },
  'ws-opts': { headers: { Host: 'www.example.com', Authorization: canary }, 'max-early-data': 2048, token: canary },
  'grpc-opts': canary,
  'reality-opts': {
    private_key: canary,
    short_id: canary,
    dest: { host: canary },
    server_names: [{ name: canary }, 'example.com'],
  },
  Hy2Opts: {
    obfs_password: canary,
    masquerade: {
      type: 'proxy',
      url: `https://user:${canary}@www.example.com:8443/${canary}?token=${canary}#${canary}`,
      content: canary,
      headers: { 'X-Key': canary },
    },
  },
  path: { '/': canary },
  constructor: canary,
  toString: canary,
  hasOwnProperty: canary,
};

const node = (id: number, name: string, ...values: readonly Row[]): Row => ({
  id: String(id),
  name,
  ...Object.fromEntries(values.flatMap((value) => Object.entries(value))),
});

export const ownNodes: readonly Row[] = [
  // the borders of the states
  node(501, 'checked in just now', checkedIn(0)),
  node(502, 'checked in 2:59 ago', checkedIn(179)),
  node(503, 'checked in 3:00 ago', checkedIn(180)),
  node(504, 'checked in 9:59 ago', checkedIn(599)),
  node(505, 'checked in 10:00 ago', checkedIn(600)),
  node(506, 'checked in a minute from now', checkedIn(-60)),
  node(507, 'checked in a year ago', checkedIn(365 * 86_400)),
  node(508, 'hidden and offline', checkedIn(3000), { type: '0' }),
  node(509, 'hidden and late', checkedIn(200), { type: '0', node_bandwidth: '5', node_bandwidth_limit: '5' }),

  // what it used
  node(511, 'exactly at its limit', measured, { node_bandwidth: '5', node_bandwidth_limit: '5' }),
  node(512, 'one byte left', measured, { node_bandwidth: '4', node_bandwidth_limit: '5' }),
  node(513, 'no limit', measured, { node_bandwidth: '18446744073709551615', node_bandwidth_limit: '0' }),
  node(514, 'over its limit and offline', checkedIn(700), { node_bandwidth: '6', node_bandwidth_limit: '5' }),
  node(515, 'over its limit, never checked in', { node_bandwidth: '6', node_bandwidth_limit: '5' }),
  node(516, 'between two numbers of JSON', measured, { node_bandwidth: '9007199254740993', traffic_rate: '999.99' }),

  // names and addresses that look special to a search
  node(521, 'the same name', { server: 'first.example.com' }),
  node(522, 'the same name', { server: 'second.example.com' }),
  node(523, '100% <b onclick="x">"fast"</b> & \'cheap\' 🐰_x_'),
  node(524, '100 percent, x and y'),
  node(525, 'STRASSE ÄÖÜ ΣΊΣΥΦΟΣ', { server: 'SHOUTING.EXAMPLE.COM' }),
  node(526, 'Straße äöü Σίσυφος', { server: 'a_b.example.com' }),
  node(527, 'back\\slash and {{ braces }}', { server: 'axb.example.com' }),

  // where it is
  node(531, '香港 01', { country: '' }),
  node(532, 'somewhere', { country: '' }),
  node(533, 'small letters', { country: 'us' }),
  node(534, 'a country that the old list does not have', { country: 'KR' }),
  node(535, 'Tokyo, but set', { country: 'HK' }),
  node(536, 'Singapore, and nonsense is set', { country: '1x' }),
  node(537, 'Frankfurt, and half a code is set', { country: 'D' }),
  // in capitals they would be two ordinary letters
  node(538, 'Seoul, and \u00df is set', { country: '\u00df' }),
  node(539, 'nowhere, and \ufb01 is set', { country: '\ufb01' }),
  node(540, 'Osaka, and \u017fe is set', { country: '\u017fe' }),
  node(608, 'Paris, and one capital is set', { country: 'dE' }),

  // settings
  node(541, 'every setting that is known', config(known)),
  node(542, 'secrets in all places', config(secretEverywhere)),
  node(543, 'settings: a secret list', config([canary, { private_key: canary }])),
  node(544, 'settings: a secret text', { custom_config: JSON.stringify(canary) }),
  node(545, 'groups that hold something else', config({ 'reality-opts': canary, Hy2Opts: [canary], ws_opts: 5 })),
  node(
    546,
    'lists of groups',
    config({ 'ws-opts': [{ path: '/a', key: canary }, canary, null, []], plugin_option: [] }),
  ),
  node(547, 'an address without a host', config({ Hy2Opts: { masquerade: { url: `file:///${canary}` } } })),
  node(548, 'an address that is no text', config({ Hy2Opts: { masquerade: { url: null, type: null } } })),
  node(549, 'a name that JavaScript knows', { custom_config: `{"__proto__":{"host":"${canary}"},"host":"a"}` }),
  node(607, 'a name that JavaScript knows, further in', {
    custom_config:
      `{"ws-opts":{"__proto__":{"path":"${canary}"},"path":"/a","headers":{"__proto__":["${canary}"]}},` +
      `"plugin_option":[{"__proto__":"${canary}","mode":"tls"}],"unknown":{"__proto__":1}}`,
  }),
  node(550, 'large and exact numbers', {
    custom_config: '{"offset_port_user":9223372036854775807,"offset_port_node":1e999,"tls":1.0,"verify_cert":-0.5}',
  }),

  // how the carriers are reached: see below
  node(551, 'one target of several down', measured),
  node(552, 'a carrier is down', measured),
  node(553, 'a carrier is slow', measured),
  node(554, 'a carrier is down, and it is late', checkedIn(200)),
  node(555, 'a carrier is down, and it never checked in'),
  node(556, 'a carrier is down, and it is hidden', measured, { type: '0' }),
  node(557, 'measured nothing yet', measured),
  node(558, 'the newest round is just fresh enough', measured),
  node(559, 'the newest round is a second too old', measured),
  node(560, 'old for other groups, fresh for its own', measured),
  node(561, 'a group without targets', measured),
  node(562, 'measuring is off', measured),
  node(563, 'nothing confirmed yet', measured),
  node(564, 'a target was added after the last round', measured),
  node(565, 'the newest round is broken', measured),
  node(566, 'a round lacks a carrier', measured),
  node(567, 'its limit is used up and a carrier is down', measured, { node_bandwidth: '9', node_bandwidth_limit: '5' }),
  ...[571, 572, 573, 574].map((id) => node(id, `a whole day of rounds ${id}`, measured)),

  // the clock of a node is ahead
  node(568, 'its clock is 30 seconds ahead', measured),
  node(569, 'its clock is 31 seconds ahead', measured),
  node(570, 'all its rounds are from tomorrow', measured),
  node(575, 'a round belongs to the next quarter of an hour', measured),

  // what cannot be read of a round
  node(576, 'one carrier cannot be read', measured),
  node(577, 'the results cannot be read', measured),
  node(578, 'the states cannot be read', measured),
  node(579, 'samples that cannot be read', measured),
  node(580, 'numbers that there cannot be', measured),
  node(585, 'the states are a list', measured),
  node(586, 'the last round measured nothing', measured),

  // it is set up to measure, and nothing came
  node(587, 'measuring is on with another number', measured),
  node(588, 'cells that are measured nearly enough', measured),
  node(589, 'hidden, and measured nothing', measured, { type: '0' }),
  node(590, 'late, and measured nothing', checkedIn(200)),
  node(591, 'nothing left, and measured nothing', measured, { node_bandwidth: '5', node_bandwidth_limit: '5' }),
  node(592, 'never checked in, and measured nothing'),

  // rates that move, and some that only look so
  node(593, 'a rate whose lowest hour is after the highest', moving(movesBy(2, 4, 0.5, 20))),
  node(594, 'a rate with an hour that no day has', moving(movesBy(2, 25, 0.5, 4))),
  node(595, 'a rate without an end', moving('{"max_rate":1e999,"max_rate_time":20,"min_rate":1,"min_rate_time":4}')),
  node(596, 'a rate whose settings are a list', moving('[]')),
  node(597, 'a rate without settings', moving('{}')),
  node(598, 'a rate that is highest and lowest at the same hour', moving(movesBy(2, 14, 0.5, 14), true, '1')),
  node(601, 'a rate that is the same at all hours', moving(movesBy(1.5, 20, 1.5, 4))),
  node(602, 'a fixed rate with the settings of a moving one', moving(movesBy(2, 20, 0.5, 4), false)),
  node(603, 'a fixed rate with settings that make no sense', moving(movesBy(2, 4, 0.5, 20), false)),
  node(604, 'a rate whose settings are texts', moving(movesBy('2.5', '20', '0.25', '4'), true, '1')),
  node(605, 'a rate that is too large', moving(movesBy(999.01, 20, 1, 4))),
  node(606, 'a rate from the first to the last hour', moving(movesBy(999, 24, 0, 0))),
];

/** What the database itself refuses to store, and what can stand there all the same from an older version. */
export const brokenConfigs: readonly (readonly [node: number, name: string, text: string])[] = [
  [581, 'settings: half a text', `{"offset_port_user":"443","server_key":"${canary}`],
  [582, 'settings: nothing at all', ''],
  [583, 'settings: only a space', ' '],
  [584, 'settings: too deep', `${'{"a":'.repeat(600)}"${canary}"${'}'.repeat(600)}`],
];

// Groups: 11 has three targets of two carriers, 12 none, 13 so many that a round takes two minutes.
const target = (id: number, group: number, carrier: string): Row => ({
  id: String(id),
  carrier,
  label: `<i>${carrier}</i> 🐰 ${id}`,
  ip: `192.0.2.${id % 100}`,
  port: '443',
  source: 'manual',
  source_key: null,
  source_host_id: null,
  group_id: String(group),
});
const targets = [
  target(1101, 11, 'telecom'),
  target(1102, 11, 'telecom'),
  target(1103, 11, 'unicom'),
  ...Array.from({ length: 13 }, (_, index) =>
    target(1301 + index, 13, ['telecom', 'unicom', 'mobile'][index % 3] ?? ''),
  ),
];

type Colour = 'green' | 'yellow' | 'red' | 'gray';
const state = (status: Colour, raw = status, more: object = {}): object => {
  const success = { green: 10, yellow: 7, red: 0, gray: 0 }[raw];
  const latency_ms = success === 0 ? null : 81.25;
  return { raw, status, streak: 2, success, attempts: 10, latency_ms, targets: 1, interval_seconds: 60, ...more };
};
const worked = (latency_ms: number): object => ({ latency_ms, error: null });
const failed = { latency_ms: null, error: 'timeout' };
const result = (target_id: number, carrier: string, ...samples: readonly object[]): object => ({
  target_id,
  carrier,
  label: '',
  samples,
});
const good = [
  result(1101, 'telecom', worked(50)),
  result(1102, 'telecom', worked(60.5), worked(61)),
  result(1103, 'unicom', worked(9)),
];
const oneDown = [result(1101, 'telecom', failed, failed), ...good.slice(1)];

const lasting = (interval_seconds: number): object => state('green', 'green', { interval_seconds });
const fine = { telecom: state('green'), unicom: state('green') };
const down = { telecom: state('red'), unicom: state('green') };

const round = (node: number, secondsAgo: number, states: object, results: readonly unknown[] = good): Row => ({
  node_id: String(node),
  minute: String(Math.floor((moment - secondsAgo) / 60)),
  measured_at: String(moment - secondsAgo),
  config_hash: 'x',
  results: JSON.stringify(results),
  states: JSON.stringify(states),
});
const probe = (node: number, group = 11, enabled = '1'): Row => ({
  node_id: String(node),
  enabled,
  threshold_ms: '250',
  group_id: String(group),
});

const probes = [
  ...[551, 552, 553, 554, 555, 556, 557, 558, 559, 563, 564, 565, 566, 567].map((id) => probe(id)),
  probe(560, 13),
  probe(561, 12),
  probe(562, 11, '0'),
  ...[568, 569, 570, 575, 576, 577, 578, 579, 580, 585, 586, 588, 589, 590, 591, 592].map((id) => probe(id)),
  probe(587, 11, '2'),
  // deleted, and what it left behind is still there
  probe(599),
];
const broken = { ...round(565, 30, fine), states: '{"telecom":{"raw":"purple"' };
const rounds = [
  round(551, 30, { telecom: state('yellow'), unicom: state('green') }, oneDown),
  ...[552, 554, 555, 556, 567, 599].flatMap((id) => [round(id, 90, down), round(id, 30, down)]),
  round(553, 30, { telecom: state('green'), unicom: state('yellow') }),
  round(558, 3 * 60, down),
  round(559, 3 * 60 + 1, down),
  round(560, 3 * 60 * minutesBetween(13), { telecom: state('red', 'red', { interval_seconds: 120 }) }, []),
  round(561, 30, fine),
  round(562, 30, down),
  round(563, 30, { telecom: state('gray', 'red'), unicom: state('gray', 'yellow') }),
  round(564, 30, fine, good.slice(1)),
  round(565, 90, down),
  broken,
  round(566, 30, { unicom: state('green') }),

  round(568, 90, fine),
  round(568, -30, down, oneDown),
  round(569, 30, fine),
  round(569, -31, down, oneDown),
  round(570, -86_400, down),
  // the moment itself is the beginning of a quarter of an hour
  round(575, 50, down, oneDown),
  round(575, -10, down, oneDown),

  round(576, 30, { telecom: state('green'), unicom: { ...state('red'), raw: canary } }),
  { ...round(577, 30, down), results: brokenText },
  { ...round(578, 30, down), states: brokenText },
  round(579, 30, fine, [
    result(1101, 'telecom', worked(50), { latency_ms: canary, error: null }),
    result(1102, 'telecom', worked(50), { latency_ms: 50, error: 'timeout' }),
    canary,
    good[2],
  ]),
  round(
    580,
    30,
    { telecom: state('green', 'green', { success: 11 }), unicom: state('green', 'green', { latency_ms: -1 }) },
    [result(1101, 'telecom', worked(-0.5)), ...good.slice(1)],
  ),
  { ...round(585, 30, fine), states: '[]' },
  round(586, 30, {}, []),
  round(587, 30, down, oneDown),
  // 12 minutes of one quarter of an hour, and 11 minutes and 54 seconds of the next: 80 and 79.3 %
  ...Array.from({ length: 12 }, (_, at) => round(588, 2700 - 60 * at, fine)),
  ...Array.from({ length: 11 }, (_, at) => round(588, 1800 - 60 * at, fine)),
  round(588, 1800 - 60 * 11, { telecom: lasting(54), unicom: lasting(54) }),
];

/** The same customer on two nodes, with two addresses on one, and each border of the 90 seconds. */
const online = (
  [
    [3, 1, 501, 0],
    [3, 2, 501, 10],
    [3, 1, 502, 20],
    [4, 1, 501, 89],
    [5, 1, 501, 90],
    [7, 1, 501, 91],
    [13, 1, 501, -30],
    [13, 1, 503, 89],
    [13, 2, 503, 90],
    [14, 1, 504, 90],
    [3, 1, 599, 1],
    // whose account is gone
    [999_999, 1, 501, 5],
  ] as const
).map(([customer, address, id, secondsAgo]): Row => ({
  user_id: String(customer),
  ip: `3fff:2:${(customer % 65_536).toString(16)}::${address}`,
  node_id: String(id),
  first_time: '1',
  last_time: String(moment - secondsAgo),
}));

/** Puts all of it into the made-up data, and days of measurements that the seed decides. Says when to ask for those. */
export function addOwnRows(tables: Tables, seed: number): ReadonlyMap<number, number> {
  const days = [571, 572, 573, 574].map((id, index) =>
    madeUpHistory(seed, 4 * seed + index, id, id, moment, [30, 31, 12, 61][index]),
  );
  const password = (row: Row): Row => ({ ...row, password: `canary-node-password-${row['id'] ?? ''}` });
  const broken = brokenConfigs.map(([id, name]) => node(id, name));
  tables.add('node', [...ownNodes, ...broken].map(password), { sort: '14', custom_config: '{}' });
  tables.add('online_log', online);
  tables.add('tcp_probe_target', [...targets, ...days.flatMap((day) => day.targets)]);
  tables.add('tcp_probe', [...probes, ...days.map((day) => day.probe)]);
  tables.add('tcp_probe_round', [...rounds, ...days.flatMap((day) => day.rounds)]);
  return new Map(days.map((day) => [Number(day.probe['node_id']), day.at]));
}
