import { secret } from '../canaries.ts';
import type { Random } from '../random.ts';
import { entryThemes } from './entry.ts';
import { nameThemes } from './names.ts';
import { leftOutTheme, optionsOf, optionThemes, place, ways } from './options.ts';
import {
  all,
  clashes,
  every,
  kinds,
  node,
  type Config,
  type Format,
  type Json,
  type Kind,
  type Theme,
  type ThemeNode,
} from './theme.ts';
import { unreadThemes } from './unread.ts';

const host = 'www.example.com';
const ws = { path: '/live', headers: { Host: 'cdn.example.com' } };
const reality = {
  private_key: secret.realityKey(80),
  server_names: [host, 'example.com'],
  short_ids: ['0123abcd', ''],
};

/** One of each kind, set up in the usual way. */
const usual: Readonly<Record<Exclude<Kind, 'unknown'>, Config>> = {
  shadowsocks: {},
  ss2022: { offset_port_node: 8388, method: '2022-blake3-aes-256-gcm', server_key: secret.serverKey(80, 32) },
  tuic: { offset_port_node: 443, host, congestion_control: 'bbr' },
  wireguard: { offset_port_node: 51_820 },
  vmess: { offset_port_node: 443, network: 'ws', security: 'tls', host, 'ws-opts': ws },
  vless: {
    offset_port_node: 443,
    network: 'tcp',
    security: 'reality',
    flow: 'xtls-rprx-vision',
    'reality-opts': reality,
  },
  trojan: { offset_port_node: 443, host },
  hysteria2: {
    offset_port_node: 443,
    host,
    Hy2Opts: {
      up_mbps: 100,
      down_mbps: 500,
      obfs: 'salamander',
      obfs_password: secret.obfs(80),
      hop_ports: '20000-20100',
    },
  },
};
type KnownKind = keyof typeof usual;
const known: readonly KnownKind[] = [
  'shadowsocks',
  'ss2022',
  'tuic',
  'wireguard',
  'vmess',
  'vless',
  'trojan',
  'hysteria2',
];
const title: Readonly<Record<KnownKind, string>> = {
  shadowsocks: 'Shadowsocks',
  ss2022: 'Shadowsocks 2022',
  tuic: 'TUIC',
  wireguard: 'WireGuard',
  vmess: 'VMess',
  vless: 'VLESS',
  trojan: 'Trojan',
  hysteria2: 'Hysteria 2',
};

/** The same key in the ways in which it can be written: as the key tool prints it, and as base64 has it elsewhere. */
const keyWithSigns = secret.realityKeyWithSigns(1);
const keyInBase64 = keyWithSigns.replaceAll('-', '+').replaceAll('_', '/');

/** Settings that are JSON, but not a map with something in it. JavaScript cannot write some of these numbers. */
const noSettings = ['{}', '[]', 'null', '123', '1.5', 'true', '"text"', '["text"]', '{"offset_port_node":443.}'];
const numbers = [
  ...['443.0', '443.9', '4.43e2', '1e20', '-1e20', '1e999', '0.1', '-0', '-0.0', '9223372036854775807'],
  ...['9223372036854775808', '12345678901234567890'],
];

/** Everything that JSON can hold, in options that are passed on as they are. */
const passedOn: readonly (readonly [name: string, options: string])[] = [
  ['whole numbers', '{"a":0,"b":-1,"c":-0,"d":9223372036854775807,"e":-9223372036854775808}'],
  ['numbers that are too large', '{"a":9223372036854775808,"b":12345678901234567890,"c":-1e20,"d":1e999,"e":-1e999}'],
  ['fractions', '{"a":1.0,"b":0.1,"c":-0.0,"d":3.14159265358979323846,"e":100000.5,"f":0.30000000000000004}'],
  ['small and large fractions', '{"a":1e-5,"b":1.5e-7,"c":1e15,"d":1e16,"e":1.5e300,"f":123456789012345680.0}'],
  ['switches and nothing', '{"a":true,"b":false,"c":null}'],
  ['empty parts', '{"a":{},"b":[],"c":"","d":[[]],"e":[{}],"f":{"g":{}}}'],
  ['lists', '[1,"2",[3,[4,5]],{"a":6,"b":[7]},[],null]'],
  ['maps inside each other', '{"a":{"b":{"c":{"d":[{"e":"f","g":["h"]},{"e":"i"}]}}}}'],
  ['names that are numbers', '{"1":"a","2":"b","10":"c","-5":"d","007":"e","1.5":"f"}'],
  ['names that count from 0', '{"0":"a","1":"b","2":"c"}'],
  ['names that count from 0 with a gap', '{"0":"a","2":"c"}'],
  [
    'names of odd characters',
    '{"":1,"true":2,"no":3,"~":4,"a b":5,"a: b":6,"- c":7,"#":8,"香港":9,"it\'s":10,"\\n":11,"é":12}',
  ],
  ['names that come twice', '{"a":1,"b":2,"a":3}'],
  [
    'texts',
    '{"a":"yes","b":"1","c":"1.0","d":" x ","e":"two\\nlines","f":"\\u9999\\u6e2f","g":"/a\\/b","h":"\\ud83d\\ude00"}',
  ],
  ['long texts', JSON.stringify({ a: 'words '.repeat(40), b: ['words '.repeat(20)], c: { d: 'words'.repeat(40) } })],
];

/** A text that stands where the name of a server belongs. */
const oddTexts = [
  ...[
    ' www.example.com ',
    'www.example.com, tls=false',
    'www.example.com\nb = direct',
    '"www.example.com"',
    '香港.example.com',
  ],
  ...['yes', '443', '1.10', 'null', '2026-03-01', '*.example.com', '# a', 'a: b', '\u0000', '😀', '${host}', '%s'],
];

const addresses = [
  ...['192.0.2.1', '2001:db8::1', '[2001:db8::1]', 'NODE.Example.COM', 'node.example.com:8443', 'node.example.com.'],
  ...[' node.example.com ', '', '1', '1.5', '0x7f000001', '节点.example.com', 'xn--3px729e.example.com'],
  ...['a.example.com, b.example.com', 'https://node.example.com/', '::ffff:192.0.2.1', '*.example.com', '- a: b'],
];

const networks = ['tcp', 'ws', 'httpupgrade', 'grpc', 'h2', 'http', 'kcp', 'quic', 'xhttp'];
const securities = ['none', 'tls', 'xtls', 'reality'];
const transports: Config = {
  offset_port_node: 443,
  host,
  'ws-opts': ws,
  'grpc-opts': { 'grpc-service-name': 'example' },
  'h2-opts': { host: [host], path: '/' },
  'http-opts': { path: ['/'] },
};
const overEach = (kind: 'vmess' | 'vless', more: Config): readonly ThemeNode[] =>
  networks.flatMap((network) =>
    securities.map((security) =>
      node(`${network} with ${security}`, kind, { ...transports, network, security, ...more }),
    ),
  );

/** For the groups of Surge and calsh-hako that hold the nodes of one region. */
const regions = (names: readonly string[]): readonly ThemeNode[] => names.map((name) => node(name, 'trojan', { host }));
const surgeAndHako: readonly Format[] = ['surge', 'calsh-hako'];
const oneRegion = (number: number, code: string, names: readonly string[], formats: readonly Format[]): Theme => ({
  number,
  name: `regions-${code}`,
  about: `every node is in the region ${code.toUpperCase()}`,
  formats,
  shows: [`regions-${code}`],
  nodes: regions(names),
});

/** A method that is not a text ends the request with an error, so each of these nodes has a theme of its own. */
const badMethod = (number: number, name: string, method: Json): Theme => ({
  number,
  name: `method-${name}`,
  about: `the method of a Shadowsocks 2022 node is a ${name}`,
  formats: all,
  shows: ['method-no-text'],
  nodes: [
    node('Before', 'trojan', { host }),
    node('A wrong method', 'ss2022', { method }),
    node('After', 'trojan', { host }),
  ],
});

const written: readonly Theme[] = [
  {
    number: 801,
    name: 'each-kind',
    about: 'one node of each kind, set up in the usual way',
    formats: every,
    shows: Object.values(kinds).map((sort) => `kind-${sort}`),
    nodes: [
      ...known.map((kind) => node(title[kind], kind, usual[kind])),
      node('A kind that nobody knows', 'unknown', { host }),
    ],
  },
  {
    number: 802,
    name: 'one-node',
    about: 'a single node',
    formats: every,
    shows: ['nodes-one'],
    nodes: [node('The only one', 'trojan', { host })],
  },
  { number: 803, name: 'no-node', about: 'no node at all', formats: every, shows: ['nodes-none'], nodes: [] },
  {
    number: 804,
    name: 'no-settings',
    about: 'nodes of each kind whose settings are empty, one value, a list, or nothing that PHP can read',
    formats: all,
    shows: ['settings-empty', 'settings-one-value', 'settings-broken'],
    nodes: known.flatMap((kind) =>
      noSettings.map((settings) => node(`${title[kind]} with ${settings}`, kind, settings)),
    ),
  },
  {
    number: 805,
    name: 'numbers',
    about: 'ports that are not whole numbers, or too large for one',
    formats: all,
    shows: ['numbers'],
    nodes: numbers.map((number) => node(`Port ${number}`, 'tuic', `{"offset_port_node":${number},"host":"${host}"}`)),
  },
  ...nameThemes,
  {
    number: 813,
    name: 'passed-on',
    about: 'options that are passed on as they are, with everything that JSON can hold',
    formats: clashes,
    shows: ['passed-on'],
    nodes: passedOn.map(([name, options]) =>
      node(name, 'trojan', `{"host":"${host}","network":"ws","ws-opts":${options}}`),
    ),
  },
  {
    number: 814,
    name: 'odd-hosts',
    about: 'texts that are no name of a server, where one belongs',
    formats: all,
    shows: ['odd-texts'],
    nodes: oddTexts.map((text) => node(`Host ${JSON.stringify(text)}`, 'trojan', { host: text })),
  },
  {
    number: 815,
    name: 'addresses',
    about: 'every form in which the address of a node may be written',
    formats: all,
    shows: ['addresses'],
    nodes: addresses.map((server) => node(`At ${JSON.stringify(server)}`, 'trojan', { host }, { server })),
  },
  {
    number: 820,
    name: 'regions-all',
    about: 'nodes of every region, of several at once and of none',
    formats: every,
    shows: ['regions-all', 'regions-several', 'regions-none'],
    nodes: regions([
      ...[
        'HK 01',
        '香港 02',
        '🇭🇰 03',
        'JP 01',
        '日本 02',
        '🇯🇵 03',
        'US 01',
        '美国 02',
        '🇺🇸 03',
        'TW 01',
        '台湾 02',
        '🇹🇼 03',
      ],
      ...['US via HK', 'TW to JP', 'TW and US', '🇯🇵 HK', '日本 and 台湾', 'RUSSIA', 'AUSTRALIA', 'Tokyo JPN'],
      ...['hk 04', 'Jp 04', '臺灣 04', '🇸🇬 SG 01', 'Singapore', 'H K', '🇭 🇰', 'HK', 'US'],
    ]),
  },
  oneRegion(821, 'hk', ['HK 01', 'HK 02'], surgeAndHako),
  oneRegion(822, 'jp', ['JP 01', '日本 02'], ['surge']),
  oneRegion(823, 'us', ['US 01'], ['surge']),
  oneRegion(824, 'tw', ['TW 01'], ['surge']),
  {
    number: 825,
    name: 'regions-none',
    about: 'no node is in a region that has a group',
    formats: surgeAndHako,
    shows: ['regions-none'],
    nodes: regions(['SG 01', '韩国 01']),
  },
  ...entryThemes,
  {
    number: 840,
    name: 'levels',
    about:
      'nodes of this group, of group 0 and of another one, on several levels, hidden ones and ones out of bandwidth',
    formats: ['clash'],
    shows: ['levels'],
    nodes: (
      [
        ['level 2', { node_class: '2' }],
        ['level 1, B', { node_class: '1' }],
        ['level 1, A', { node_class: '1' }],
        ['level 0', { node_class: '0' }],
        ['level 100', { node_class: '100' }],
        ['level 101', { node_class: '101' }],
        ['hidden', { type: '0' }],
        ['bandwidth used up', { node_bandwidth: '10', node_bandwidth_limit: '10' }],
        ['bandwidth more than used up', { node_bandwidth: '11', node_bandwidth_limit: '10' }],
        ['one byte of bandwidth left', { node_bandwidth: '9', node_bandwidth_limit: '10' }],
        ['bandwidth without a limit', { node_bandwidth: '10', node_bandwidth_limit: '0' }],
        ['offline and blocked', { online: '0', gfw_block: '1', node_heartbeat: '1' }],
        ['group 0, level 1000', { node_group: '0', node_class: '1000' }],
        ['group 0, level 1001', { node_group: '0', node_class: '1001' }],
        ['group 65535, level 0', { node_group: '65535', node_class: '0' }],
      ] as const
    ).map(([name, values]) => node(name, 'trojan', { host }, values)),
  },
  {
    number: 850,
    name: 'credentials',
    about: 'one node for each way in which a customer proves who they are',
    formats: all,
    shows: ['credentials'],
    nodes: [
      node('Shadowsocks', 'shadowsocks', {}),
      node('Shadowsocks 2022, 16 bytes', 'ss2022', { method: '2022-blake3-aes-128-gcm' }),
      node('Shadowsocks 2022, 32 bytes', 'ss2022', { method: '2022-blake3-aes-256-gcm' }),
      node('TUIC', 'tuic', { host }),
      node('VMess', 'vmess', {}),
      node('Hysteria 2', 'hysteria2', { host }),
    ],
  },
  badMethod(860, 'number', 5),
  badMethod(861, 'switch', true),
  badMethod(862, 'list', ['2022-blake3-aes-128-gcm']),
  {
    number: 870,
    name: 'vmess-transports',
    about: 'VMess over every transport, with every kind of security',
    formats: all,
    shows: ['vmess-transports'],
    nodes: overEach('vmess', {}),
  },
  {
    number: 871,
    name: 'vless-transports',
    about: 'VLESS over every transport, with every kind of security',
    formats: all,
    shows: ['vless-transports'],
    nodes: overEach('vless', { flow: 'xtls-rprx-vision', 'reality-opts': reality }),
  },
  {
    number: 872,
    name: 'trojan-transports',
    about: 'Trojan over every transport',
    formats: all,
    shows: ['trojan-transports'],
    nodes: networks.map((network) => node(`over ${network}`, 'trojan', { ...transports, network })),
  },
  {
    number: 890,
    name: 'reality-keys',
    about: 'one REALITY private key in both alphabets of base64: every node has the same public key',
    formats: all,
    shows: ['reality-keys'],
    nodes: (
      [
        ['with - and _', keyWithSigns],
        ['with + and /', keyInBase64],
        ['with + and /, and = at its end', `${keyInBase64}=`],
      ] as const
    ).map(([name, private_key]) =>
      node(`The key ${name}`, 'vless', { ...usual.vless, 'reality-opts': { ...reality, private_key } }),
    ),
  },
  ...unreadThemes,
  leftOutTheme,
  {
    number: 897,
    name: 'hysteria2-no-password',
    about: 'Hysteria 2 with gecko and no password for it: it hides nothing, and no size of a packet is said',
    formats: all,
    shows: ['hysteria2-no-password'],
    nodes: [node('Hysteria 2 with gecko and no password', 'hysteria2', { host, Hy2Opts: { obfs: 'gecko' } })],
  },
  {
    number: 898,
    name: 'plugin-equals',
    about: 'the options of a plugin as a text, in which a value has a second =: it belongs to the value',
    formats: ['surge'],
    shows: ['plugin-equals'],
    nodes: [
      node('obfs=http=1, which is no mode', 'shadowsocks', {
        plugin: 'obfs',
        plugin_option: `obfs=http=1;obfs-host=${host}`,
      }),
      node('obfs=http', 'shadowsocks', { plugin: 'obfs', plugin_option: `obfs=http;obfs-host=${host}` }),
    ],
  },
  {
    number: 899,
    name: 'switch-words',
    about: 'texts with a word for yes in them, as allow_insecure of TUIC: it counts alone, or with spaces around it',
    formats: ['surge'],
    shows: ['switch-words'],
    nodes: ['not on', 'on or off', '\u000bon\u000b'].map((allow_insecure) =>
      node(`allow_insecure is ${JSON.stringify(allow_insecure)}`, 'tuic', { host, allow_insecure }),
    ),
  },
];

const places: readonly [string, ...string[]] = [
  '🇭🇰 香港',
  '🇯🇵 日本',
  '🇺🇸 美国',
  '🇹🇼 台湾',
  '🇸🇬 新加坡',
  'HK',
  'JP',
  'US',
  'TW',
  'DE',
  'US via HK',
  'Test: #',
];
const inUse: readonly [KnownKind, ...KnownKind[]] = ['trojan', ...known];

/** A node as the seed wants it: set up in the usual way, and then up to three options in one of their ways. */
function fromSeed(random: Random, index: number): ThemeNode {
  const kind = random.pick(inUse);
  let config = usual[kind];
  const changed = new Set<string>();
  const options = optionsOf(kind);
  for (let i = options.length === 0 ? 0 : random.whole(0, 3); i > 0; i--) {
    const option = options[random.whole(0, options.length - 1)];
    const [first = '', ...rest] = option?.path.split('.') ?? [];
    if (!option || changed.has(first)) continue;
    changed.add(first);
    const values = option.values[random.pick(ways)];
    config = place(config, [first, ...rest], values[random.whole(0, values.length - 1)]);
  }
  return node(`${random.pick(places)} ${String(index + 1).padStart(2, '0')}`, kind, config);
}

/** Every theme. What the seed makes is one of them, so that another seed leaves all the others as they are. */
export const themes = (random: Random): readonly Theme[] => [
  ...optionThemes,
  ...written,
  {
    number: 880,
    name: 'many-nodes',
    about: 'sixty nodes of all kinds, made from the seed',
    formats: every,
    shows: ['nodes-many'],
    nodes: Array.from({ length: 60 }, (_, index) => fromSeed(random, index)),
  },
];
