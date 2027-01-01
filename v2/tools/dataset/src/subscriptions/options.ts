import { secret } from '../canaries.ts';
import {
  all,
  clashes,
  node,
  type Config,
  type Format,
  type Json,
  type Kind,
  type Theme,
  type ThemeNode,
} from './theme.ts';

// Every option of a node's settings that the subscriptions read, and what can stand there. Each option is a theme.

/** The four ways in which an option can stand in the settings. */
export const ways = ['there', 'missing', 'empty', 'wrong'] as const;
type Way = (typeof ways)[number];

export interface Option {
  readonly kind: Kind;
  /** Where it stands: `host`, or `Hy2Opts.obfs`. */
  readonly path: string;
  /** What the theme and the required cases call it. */
  readonly name: string;
  readonly formats: readonly Format[];
  /** The other settings of these nodes. */
  readonly base: Config;
  /** `undefined` leaves it out. null counts as missing, because PHP's `??` takes it so. */
  readonly values: Readonly<Record<Way, readonly (Json | undefined)[]>>;
  /** Settings that stand for themselves, after the values: other spellings, and what wins over what. */
  readonly more?: readonly (readonly [name: string, config: Config])[];
}

const surge: readonly Format[] = ['surge'];
const host = 'www.example.com';
const missing = [undefined, null];

const text = (...there: readonly Json[]): Option['values'] => ({
  there,
  missing,
  empty: [''],
  wrong: [5, 1.5, true, false, ['www.example.com'], { a: 'www.example.com' }],
});
/** Switches are written by hand, so they come as numbers and as texts too. */
const flag: Option['values'] = {
  there: [true, false],
  missing,
  empty: ['', [], {}],
  wrong: [1, 0, 2, 0.5, '1', '0', 'true', 'false', 'yes', 'no', 'on', 'off', 'abc', [false], { a: 1 }],
};
const port: Option['values'] = {
  there: [8443, '8443'],
  missing,
  empty: [''],
  wrong: [0, -1, 70_000, 8443.9, '8443.9', ' 8443 ', '8443abc', 'abc', '1e3', true, false, [], [8443], { a: 1 }],
};
const megabits: Option['values'] = {
  there: [100, '100'],
  missing,
  empty: ['', 0, '0', []],
  wrong: [-5, 99.9, 0.5, '99.9', '0.5', '100 Mbps', ' 100', 'fast', true, false, [100], { a: 1 }],
};
const seconds = (...there: readonly Json[]): Option['values'] => ({
  there,
  missing,
  empty: ['', 0, []],
  wrong: [-1, 7.9, '60s', 'abc', true, false, [60], { a: 60 }],
});

const ws = { path: '/live', headers: { Host: 'cdn.example.com' } };
const wsOptions: Option['values'] = {
  there: [
    ws,
    { path: '/live' },
    { headers: { Host: 'cdn.example.com' } },
    { path: '/live?ed=2048', 'max-early-data': 2048, 'early-data-header-name': 'Sec-WebSocket-Protocol' },
  ],
  missing,
  empty: ['', {}, [], { path: '', headers: { Host: '' } }, { path: null, headers: null }, { headers: {} }],
  wrong: [
    'text',
    5,
    true,
    ['/live'],
    { path: 5, headers: { Host: 5 } },
    { path: ['/live'], headers: { Host: ['cdn.example.com'] } },
    { path: { a: '/live' }, headers: { Host: { a: 'cdn.example.com' } } },
    { path: true, headers: { Host: false } },
    { headers: 'cdn.example.com' },
    { headers: { host: 'cdn.example.com' } },
  ],
};
/** Settings that are passed on as they are. */
const passed = (...there: readonly Json[]): Option['values'] => ({
  there,
  missing,
  empty: ['', {}, []],
  wrong: ['text', 5, true],
});
const header: Option['values'] = {
  there: [
    { type: 'http', request: { headers: { Host: ['a.example.com', 'b.example.com'] } } },
    { type: 'none', request: { headers: { Host: ['a.example.com'] } } },
    { request: { headers: { Host: ['a.example.com'] } } },
    { type: 'http' },
    { type: 'none' },
    { type: 'tcp' },
    { type: 'ws' },
    { type: 'srtp' },
  ],
  missing,
  empty: [
    '',
    {},
    [],
    { type: '' },
    { type: null },
    { request: { headers: { Host: [''] } } },
    { request: { headers: { Host: [] } } },
  ],
  wrong: [
    'http',
    5,
    { type: 'HTTP' },
    { type: ['http'] },
    { type: 5 },
    { type: true },
    { request: 'a.example.com' },
    { request: { headers: { Host: 'a.example.com' } } },
    { request: { headers: { Host: { a: 'a.example.com' } } } },
    { request: { headers: { Host: [5, 'a.example.com'] } } },
    { request: { headers: { Host: [['a.example.com']] } } },
  ],
};
const networks = ['tcp', 'ws', 'httpupgrade', 'grpc', 'h2', 'http', 'kcp', 'quic', 'xhttp'];
const network: Option['values'] = {
  there: networks,
  missing,
  empty: [''],
  wrong: ['none', 'WS', ' ws', 5, true, ['ws'], { a: 'ws' }],
};
const security: Option['values'] = {
  there: ['none', 'tls', 'xtls', 'reality'],
  missing,
  empty: [''],
  wrong: ['TLS', ' tls', 5, true, false, ['tls'], { a: 'tls' }],
};

const key = secret.realityKey(1);
const standard = key.replaceAll('-', '+').replaceAll('_', '/');
const publicKey = 'made-up-public-key';
const tls: Config = { offset_port_node: 443, network: 'tcp', security: 'tls', host };
const overWs: Config = { offset_port_node: 443, network: 'ws', security: 'tls', host };
const overGrpc: Config = { offset_port_node: 443, network: 'grpc', security: 'tls', host };
const reality: Config = { offset_port_node: 443, network: 'tcp', security: 'reality', host, flow: 'xtls-rprx-vision' };
const realityWith = (options: Config): Config => ({ ...reality, 'reality-opts': options });
const hysteria: Config = { offset_port_node: 443, host };

/** The name of the server can also stand in the header of tcp, and that place counts for ws too. */
const hostInHeader: Config = { request: { headers: { Host: ['header.example.com'] } } };
const headerOverWs: Option['more'] = [
  ['Host in header, over ws', { ...overWs, header: hostInHeader }],
  ['Host in header, and ws-opts without one', { ...overWs, header: hostInHeader, 'ws-opts': { path: '/live' } }],
  ['Host in header, and another in ws-opts', { ...overWs, header: hostInHeader, 'ws-opts': ws }],
];

/** An option that has a second spelling: the first one wins, unless it is null. */
const spellings = (first: string, second: string, base: Config, one: Json, two: Json): Option['more'] => [
  [`${second} instead`, { ...base, [second]: two }],
  [`${first} and ${second}`, { ...base, [first]: one, [second]: two }],
  [`${first} is null, ${second} is there`, { ...base, [first]: null, [second]: two }],
  [`${first} is empty, ${second} is there`, { ...base, [first]: {}, [second]: two }],
];

const option = (
  kind: Kind,
  path: string,
  formats: readonly Format[],
  base: Config,
  values: Option['values'],
  more?: Option['more'],
): Option => ({
  kind,
  path,
  name: path.replace(/^.*\./, '').replaceAll('_', '-'),
  formats,
  base,
  values,
  ...(more && { more }),
});

/** The two ports, which every kind but Shadowsocks reads in the same way. */
const ports = (kind: Kind, base: Config): readonly Option[] => {
  const others = Object.fromEntries(Object.entries(base).filter(([name]) => name !== 'offset_port_node'));
  return [
    option(kind, 'offset_port_user', all, { ...others, offset_port_node: 9443 }, port),
    option(kind, 'offset_port_node', all, others, {
      there: [9443, '9443'],
      missing,
      empty: [''],
      wrong: ['abc', [9443]],
    }),
  ];
};

/** By kind, in the order of their numbers: a new one goes to the end of its kind. */
const byKind: Readonly<Partial<Record<Kind, readonly Option[]>>> = {
  shadowsocks: [
    option(
      'shadowsocks',
      'plugin',
      all,
      { plugin_option: { mode: 'tls', host } },
      {
        there: ['obfs', 'obfs-local', 'simple-obfs', 'v2ray-plugin', 'shadow-tls'],
        missing,
        empty: [''],
        wrong: ['OBFS', 5, true, ['obfs'], { a: 'obfs' }],
      },
    ),
    option(
      'shadowsocks',
      'plugin_option',
      all,
      { plugin: 'obfs' },
      {
        there: [
          { mode: 'http', host },
          { mode: 'tls', host },
          { mode: 'http' },
          { host },
          { mode: 'quic', host },
          `obfs=http;obfs-host=${host}`,
          `obfs-host=${host};obfs=tls`,
          'obfs=http',
          'obfs=http;obfs-host',
          'obfs=http;obfs-host=a=b;;fast-open=true',
          'obfs=quic',
        ],
        missing,
        empty: ['', {}, [], { mode: '', host: '' }, { mode: 'http', host: '' }, { mode: 'http', host: null }, ';'],
        wrong: [
          'tls',
          5,
          true,
          ['http', host],
          { mode: ['http'], host },
          { mode: 'http', host: 5 },
          { mode: 'http', host: [host] },
          { mode: 'http', host: true },
        ],
      },
      spellings('plugin_option', 'plugin-opts', { plugin: 'obfs' }, { mode: 'tls', host }, { mode: 'http', host }),
    ),
    option('shadowsocks', 'udp', all, {}, flag),
  ],
  ss2022: [
    ...ports('ss2022', { method: '2022-blake3-aes-128-gcm' }),
    option(
      'ss2022',
      'method',
      all,
      { offset_port_node: 443 },
      {
        there: [
          '2022-blake3-aes-128-gcm',
          '2022-blake3-aes-256-gcm',
          '2022-blake3-chacha8-poly1305',
          '2022-blake3-chacha12-poly1305',
          '2022-blake3-chacha20-poly1305',
        ],
        missing,
        empty: [''],
        // anything but a text ends in an error, so those are themes of their own: see method-* in themes.ts
        wrong: ['aes-128-gcm', '2022-BLAKE3-AES-128-GCM', ' 2022-blake3-aes-128-gcm'],
      },
    ),
    option(
      'ss2022',
      'server_key',
      all,
      { offset_port_node: 443, method: '2022-blake3-aes-256-gcm' },
      text(secret.serverKey(1, 32)),
    ),
    option('ss2022', 'udp', all, { offset_port_node: 443 }, flag),
    option('ss2022', 'uot', clashes, { offset_port_node: 443 }, flag),
  ],
  tuic: [
    ...ports('tuic', { host }),
    option('tuic', 'host', all, { offset_port_node: 443 }, text(host)),
    option('tuic', 'congestion_control', clashes, { offset_port_node: 443, host }, text('bbr', 'cubic', 'new_reno')),
    option('tuic', 'allow_insecure', surge, { offset_port_node: 443, host }, flag),
  ],
  vmess: [
    ...ports('vmess', tls),
    option('vmess', 'security', all, { ...tls, 'reality-opts': { private_key: key } }, security),
    option('vmess', 'encryption', clashes, tls, text('auto', 'none', 'zero', 'aes-128-gcm')),
    option('vmess', 'network', all, { ...tls, 'ws-opts': ws }, network),
    option('vmess', 'header', all, tls, header, headerOverWs),
    option('vmess', 'host', all, { ...overWs, 'ws-opts': { path: '/live' } }, text(host)),
    option('vmess', 'allow_insecure', all, tls, flag),
    option('vmess', 'udp', all, tls, flag),
    option(
      'vmess',
      'ws-opts',
      all,
      overWs,
      wsOptions,
      spellings('ws-opts', 'ws_opts', overWs, ws, { path: '/second', headers: { Host: 'second.example.com' } }),
    ),
    option(
      'vmess',
      'h2-opts',
      clashes,
      { ...tls, network: 'h2' },
      passed({ host: [host], path: '/' }),
      spellings('h2-opts', 'h2_opts', { ...tls, network: 'h2' }, { path: '/first' }, { path: '/second' }),
    ),
    option(
      'vmess',
      'http-opts',
      clashes,
      { ...tls, network: 'http' },
      passed({ method: 'GET', path: ['/', '/video'], headers: { Connection: ['keep-alive'] } }),
      spellings('http-opts', 'http_opts', { ...tls, network: 'http' }, { path: ['/first'] }, { path: ['/second'] }),
    ),
    option(
      'vmess',
      'grpc-opts',
      clashes,
      overGrpc,
      passed({ 'grpc-service-name': 'example' }),
      spellings('grpc-opts', 'grpc_opts', overGrpc, { 'grpc-service-name': 'one' }, { 'grpc-service-name': 'two' }),
    ),
    option('vmess', 'sni', surge, overWs, text('sni.example.com')),
    option('vmess', 'path', surge, overWs, text('/path'), [
      ['path, and another in ws-opts', { ...overWs, path: '/path', 'ws-opts': { path: '/live' } }],
      ['path, and ws-opts without one', { ...overWs, path: '/path', 'ws-opts': { headers: {} } }],
    ]),
  ],
  vless: [
    ...ports('vless', tls),
    option('vless', 'security', all, { ...tls, 'reality-opts': { private_key: key } }, security),
    option('vless', 'network', all, { ...tls, flow: 'xtls-rprx-vision', 'ws-opts': ws }, network),
    option('vless', 'header', all, tls, header, headerOverWs),
    option('vless', 'host', all, overWs, text(host)),
    option('vless', 'allow_insecure', all, tls, flag),
    option(
      'vless',
      'flow',
      all,
      tls,
      {
        ...text('xtls-rprx-vision', 'xtls-rprx-vision-udp443', 'xtls-rprx-direct'),
        wrong: [5, true, false, ['xtls-rprx-vision'], 'none', 'XTLS-RPRX-VISION'],
      },
      [
        ['an unknown flow over ws', { ...overWs, flow: 'another' }],
        ['an unknown flow without TLS', { ...tls, security: 'none', flow: 'another' }],
        ['a flow and an empty network', { ...tls, network: '', flow: 'xtls-rprx-vision' }],
      ],
    ),
    option('vless', 'fingerprint', clashes, tls, text('chrome', 'safari')),
    option('vless', 'udp', clashes, tls, flag),
    option('vless', 'reality-opts', all, reality, {
      there: [{ private_key: key, server_names: [host], short_ids: ['0123abcd'] }, { private_key: key }],
      missing,
      empty: ['', {}, []],
      wrong: ['none', 5, true, [key]],
    }),
    option('vless', 'reality-opts.private_key', all, realityWith({ short_ids: ['01'] }), {
      there: [key, standard, `${standard}=`, ` ${key}\n`],
      missing,
      empty: ['', ' '],
      wrong: [key.slice(4), `${key}AAAA`, `${key}==`, 'not base64!', 5, true, [key], { a: key }],
    }),
    option('vless', 'reality-opts.public_key', all, realityWith({ short_ids: ['01'] }), text(publicKey), [
      ['public_key and a private_key', realityWith({ private_key: key, public_key: publicKey })],
      ['public_key and a broken private_key', realityWith({ private_key: 'broken', public_key: publicKey })],
    ]),
    option(
      'vless',
      'reality-opts.server_names',
      all,
      realityWith({ private_key: key }),
      {
        there: [['a.example.com', 'b.example.com'], [host]],
        missing,
        empty: ['', [], {}, ['', 'b.example.com'], [null, 'b.example.com']],
        wrong: ['a.example.com', 5, { a: host }, { '1': host }, [5], [true], [[host]], [{ a: host }]],
      },
      [['no server_names, and Host in header', { ...realityWith({ private_key: key }), header: hostInHeader }]],
    ),
    option('vless', 'reality-opts.short_ids', all, realityWith({ private_key: key, server_names: [host] }), {
      there: [['0123abcd', ''], ['01'], ['00'], ['1e10']],
      missing,
      empty: ['', [], {}, ['', '0123abcd'], [null, '0123abcd']],
      wrong: ['0123abcd', 5, [12], [0], [1.5], [1e20], [true], [false], [['01']], { '0': '01' }],
    }),
    option(
      'vless',
      'ws-opts',
      all,
      overWs,
      wsOptions,
      spellings('ws-opts', 'ws_opts', overWs, ws, { path: '/second', headers: { Host: 'second.example.com' } }),
    ),
    option(
      'vless',
      'h2-opts',
      clashes,
      { ...tls, network: 'h2' },
      passed({ host: [host], path: '/' }),
      spellings('h2-opts', 'h2_opts', { ...tls, network: 'h2' }, { path: '/first' }, { path: '/second' }),
    ),
    option(
      'vless',
      'grpc-opts',
      all,
      overGrpc,
      {
        there: [
          { 'grpc-service-name': 'example' },
          { serviceName: 'other' },
          { 'grpc-service-name': 'example', serviceName: 'other' },
          { 'grpc-service-name': null, serviceName: 'other' },
          { 'grpc-service-name': '', serviceName: 'other' },
        ],
        missing,
        empty: ['', {}, [], { 'grpc-service-name': '' }],
        wrong: ['text', 5, true, ['example'], { 'grpc-service-name': 5 }, { 'grpc-service-name': ['example'] }],
      },
      spellings('grpc-opts', 'grpc_opts', overGrpc, { 'grpc-service-name': 'one' }, { 'grpc-service-name': 'two' }),
    ),
    option('vless', 'servicename', surge, overGrpc, text('example')),
    option('vless', 'path', surge, overWs, text('/path'), [
      ['path, and another in ws-opts', { ...overWs, path: '/path', 'ws-opts': { path: '/live' } }],
      ['path, and ws-opts without one', { ...overWs, path: '/path', 'ws-opts': { headers: {} } }],
    ]),
  ],
  trojan: [
    ...ports('trojan', { host }),
    option('trojan', 'header', all, { offset_port_node: 443, host, network: 'ws' }, header),
    option('trojan', 'network', all, { offset_port_node: 443, host, 'ws-opts': ws }, network),
    option('trojan', 'host', all, { offset_port_node: 443 }, text(host), [
      ['host and sni', { offset_port_node: 443, host, sni: 'sni.example.com' }],
      ['host is empty, sni is there', { offset_port_node: 443, host: '', sni: 'sni.example.com' }],
      ['host is null, sni is there', { offset_port_node: 443, host: null, sni: 'sni.example.com' }],
    ]),
    option('trojan', 'sni', surge, { offset_port_node: 443 }, text('sni.example.com')),
    option('trojan', 'allow_insecure', all, { offset_port_node: 443, host }, flag),
    option('trojan', 'udp', all, { offset_port_node: 443, host }, flag),
    option(
      'trojan',
      'ws-opts',
      all,
      { offset_port_node: 443, host, network: 'ws' },
      wsOptions,
      spellings('ws-opts', 'ws_opts', { offset_port_node: 443, host, network: 'ws' }, ws, { path: '/second' }),
    ),
    option(
      'trojan',
      'grpc-opts',
      clashes,
      { offset_port_node: 443, host, network: 'grpc' },
      passed({ 'grpc-service-name': 'example' }),
      spellings(
        'grpc-opts',
        'grpc_opts',
        { offset_port_node: 443, host, network: 'grpc' },
        { 'grpc-service-name': 'one' },
        { 'grpc-service-name': 'two' },
      ),
    ),
  ],
  hysteria2: [
    ...ports('hysteria2', { host }),
    option('hysteria2', 'host', all, { offset_port_node: 443 }, text(host)),
    option('hysteria2', 'allow_insecure', surge, hysteria, flag),
    option('hysteria2', 'Hy2Opts', all, hysteria, passed({ up_mbps: 100, down_mbps: 500, hop_ports: '20000-20100' })),
    option('hysteria2', 'Hy2Opts.up_mbps', clashes, hysteria, megabits),
    option('hysteria2', 'Hy2Opts.down_mbps', all, hysteria, megabits),
    option(
      'hysteria2',
      'Hy2Opts.obfs',
      all,
      { ...hysteria, Hy2Opts: { obfs_password: secret.obfs(1) } },
      {
        there: ['salamander', 'gecko', 'another'],
        missing,
        empty: [''],
        wrong: ['Salamander', 5, true, false, ['salamander'], { a: 'salamander' }],
      },
    ),
    option(
      'hysteria2',
      'Hy2Opts.obfs_password',
      all,
      { ...hysteria, Hy2Opts: { obfs: 'salamander' } },
      text(secret.obfs(2)),
    ),
    ...['min', 'max'].map((which) =>
      option(
        'hysteria2',
        `Hy2Opts.obfs_${which}_packet_size`,
        clashes,
        { ...hysteria, Hy2Opts: { obfs: 'gecko', obfs_password: secret.obfs(3) } },
        seconds(700, '700'),
      ),
    ),
    option(
      'hysteria2',
      'Hy2Opts.hop_ports',
      all,
      { ...hysteria, Hy2Opts: { hop_interval: 60 } },
      {
        there: ['20000-20100', '20000-20100,30000', ' 20000 - 20100 , 30000 ', 20_000],
        missing,
        empty: ['', ' '],
        wrong: [0, 1.5, true, false, ['20000-20100'], { a: '20000-20100' }, 'a\tb'],
      },
    ),
    option(
      'hysteria2',
      'Hy2Opts.hop_interval',
      all,
      { ...hysteria, Hy2Opts: { hop_ports: '20000-20100' } },
      seconds(60, '60', 5, 4),
    ),
  ],
};
const numberOfKind: Readonly<Partial<Record<Kind, number>>> = {
  shadowsocks: 101,
  ss2022: 121,
  tuic: 141,
  vmess: 161,
  vless: 181,
  trojan: 211,
  hysteria2: 231,
};

const isMap = (value: Json): value is Config => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A copy of the settings with one more value in it, or as they are when there is no value. */
function place(config: Config, [first = '', ...rest]: readonly string[], value: Json | undefined): Config {
  if (value === undefined) return config;
  if (rest.length === 0) return { ...config, [first]: value };
  const inner = config[first] ?? {};
  if (!isMap(inner)) throw new TypeError(`nothing can stand inside ${first}`);
  return { ...config, [first]: place(inner, rest, value) };
}

/** Whether the settings have something at this place. */
function has(config: Config, [first = '', ...rest]: readonly string[]): boolean {
  const inner = config[first];
  return inner !== undefined && (rest.length === 0 || (isMap(inner) && has(inner, rest)));
}

const short = (value: Json): string => {
  const written = JSON.stringify(value);
  return written.length > 60 ? `${written.slice(0, 57)}...` : written;
};

/** With a slash: with a dot, some of them look like the name of a server, which the check of the recordings looks for. */
const readable = (path: string): string => path.replaceAll('.', '/');

export const optionThemes: readonly Theme[] = Object.values(byKind).flatMap((options) =>
  options.map(({ kind, path, name, formats, base, values, more = [] }, index) => ({
    number: (numberOfKind[kind] ?? 0) + index,
    name: `${kind}-${name.toLowerCase()}`,
    about: `${kind}: what can stand in ${readable(path)}`,
    formats,
    shows: ways.map((way) => `${kind}-${name}-${way}`),
    nodes: [
      ...ways.flatMap((way) =>
        values[way].map((value): ThemeNode =>
          node(
            `${readable(path)} ${value === undefined ? 'is not there' : `is ${short(value)}`}`,
            kind,
            place(base, path.split('.'), value),
          ),
        ),
      ),
      ...more.map(([title, config]) => node(title, kind, config)),
    ],
  })),
);

/**
 * Options that are in their own `base`. In the themes above, their node with the name "is not there" has the value of
 * the base, so that only null shows a missing one. What was recorded stays as it is; here they are really left out. Do
 * not add to these: the base of a new option must not have it.
 */
const inBase = Object.values(byKind)
  .flat()
  .filter(({ path, base }) => has(base, path.split('.')));
export const leftOutTheme: Theme = {
  number: 896,
  name: 'left-out',
  about: 'VMess and VLESS without security, without network and without host',
  formats: all,
  shows: ['left-out'],
  nodes: inBase.map(({ kind, path, base }) =>
    node(`${kind} without ${path}`, kind, Object.fromEntries(Object.entries(base).filter(([name]) => name !== path))),
  ),
};

/** Settings with some options in one of the ways of the themes, for the nodes that the seed makes. */
export const optionsOf = (kind: Kind): readonly Option[] => byKind[kind] ?? [];
export { place };
