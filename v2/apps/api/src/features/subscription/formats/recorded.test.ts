import { fromPhpJson } from '@panel/legacy';
import { describe, expect, test } from 'vitest';
import type { Format, Profile, SubscribedNode } from '../format.ts';
import { customer, recorded } from '../testing.ts';
import { clash } from './clash.ts';
import { stash } from './stash.ts';
import { surge } from './surge.ts';

// What the old panel wrote for some nodes that differ in one setting, from v2/recordings. Each name of a node is the
// one of the recording, and says what stands in that setting. `panel check recordings` compares many more, with the
// whole panel; these few are here because they take a hundredth of its time.

type Settings = Readonly<Record<string, unknown>>;
interface Theme {
  readonly kind: number;
  /** What all its nodes have. */
  readonly base: Settings;
  /** The setting in which they differ, such as `Hy2Opts.obfs`. */
  readonly at: string;
  /** What stands there in each node; undefined leaves the settings as they are. */
  readonly values: readonly unknown[];
  /** Nodes with a name of their own, and all their settings. */
  readonly more?: Settings;
  /** The formats that do not read this setting, so there is no recording of it for them. */
  readonly unreadBy?: readonly string[];
}

const host = 'www.example.com';
const ws = { path: '/live', headers: { Host: 'cdn.example.com' } };
const port = { offset_port_node: 443 };
const tls = { ...port, network: 'tcp', security: 'tls', host };
const overWs = { ...tls, network: 'ws' };
const overGrpc = { ...tls, network: 'grpc' };
const reality = { ...port, network: 'tcp', security: 'reality', host, flow: 'xtls-rprx-vision' };
const key = Buffer.from('canary-reality-private-key-00001').toString('base64url');
const networks = ['tcp', 'ws', 'httpupgrade', 'grpc', 'h2', 'http', 'kcp', undefined, null, ''];
const headers = [
  { type: 'http' },
  { type: 'none' },
  { type: 'ws' },
  { request: { headers: { Host: ['a.example.com'] } } },
  { request: { headers: { Host: [''] } } },
];
const inHeader = { request: { headers: { Host: ['header.example.com'] } } };
const severalWs = [
  ws,
  { path: '/live' },
  { headers: { Host: 'cdn.example.com' } },
  { path: '', headers: { Host: '' } },
];
const second = { path: '/second', headers: { Host: 'second.example.com' } };
/** An option that can be written in two ways. */
const twoWays = (first: string, other: string, base: Settings, one: unknown, two: unknown): Settings => ({
  [`${other} instead`]: { ...base, [other]: two },
  [`${first} and ${other}`]: { ...base, [first]: one, [other]: two },
});

const [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan, hysteria2] = [0, 1, 2, 11, 12, 14, 15];
const themes: Readonly<Record<string, Theme>> = {
  'shadowsocks-plugin': {
    kind: shadowsocks,
    base: { plugin_option: { mode: 'tls', host } },
    at: 'plugin',
    values: ['obfs', 'obfs-local', 'simple-obfs', 'v2ray-plugin', undefined, '', 'OBFS'],
  },
  'shadowsocks-plugin-option': {
    kind: shadowsocks,
    base: { plugin: 'obfs' },
    at: 'plugin_option',
    values: [
      ...[{ mode: 'http', host }, { mode: 'tls', host }, { mode: 'http' }, { host }, { mode: 'quic', host }],
      ...[`obfs=http;obfs-host=${host}`, `obfs-host=${host};obfs=tls`, 'obfs=http', 'obfs=http;obfs-host'],
      ...['obfs=http;obfs-host=a=b;;fast-open=true', 'obfs=quic', 'tls', '', undefined],
    ],
    more: twoWays('plugin_option', 'plugin-opts', { plugin: 'obfs' }, { mode: 'tls', host }, { mode: 'http', host }),
  },
  'shadowsocks-udp': { kind: shadowsocks, base: {}, at: 'udp', values: [true, false, undefined, '0', 'off'] },
  'ss2022-method': {
    kind: shadowsocks2022,
    base: port,
    at: 'method',
    values: [
      ...['2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-poly1305', 'aes-128-gcm'],
      undefined,
    ],
  },
  'ss2022-server-key': {
    kind: shadowsocks2022,
    base: { ...port, method: '2022-blake3-aes-256-gcm' },
    at: 'server_key',
    values: [5, true, '', undefined],
  },
  'tuic-host': { kind: tuic, base: port, at: 'host', values: [host, undefined, '', 5] },
  'vmess-security': { kind: vmess, base: tls, at: 'security', values: ['none', 'tls', 'xtls', 'reality', undefined] },
  'vmess-network': { kind: vmess, base: { ...tls, 'ws-opts': ws }, at: 'network', values: networks },
  'vmess-header': {
    kind: vmess,
    base: tls,
    at: 'header',
    values: headers,
    more: {
      'Host in header, over ws': { ...overWs, header: inHeader },
      'Host in header, and another in ws-opts': { ...overWs, header: inHeader, 'ws-opts': ws },
    },
  },
  'vmess-host': {
    kind: vmess,
    base: { ...overWs, 'ws-opts': { path: '/live' } },
    at: 'host',
    values: [host, null, ''],
  },
  'vmess-ws-opts': {
    kind: vmess,
    base: overWs,
    at: 'ws-opts',
    values: severalWs,
    more: twoWays('ws-opts', 'ws_opts', overWs, ws, second),
  },
  'vmess-sni': { kind: vmess, base: overWs, at: 'sni', values: ['sni.example.com', ''], unreadBy: ['clash', 'stash'] },
  'vmess-path': {
    kind: vmess,
    base: overWs,
    at: 'path',
    values: ['/path', undefined],
    more: { 'path, and another in ws-opts': { ...overWs, path: '/path', 'ws-opts': { path: '/live' } } },
    unreadBy: ['clash', 'stash'],
  },
  'vless-security': {
    kind: vless,
    base: { ...tls, 'reality-opts': { private_key: key } },
    at: 'security',
    values: ['none', 'tls', 'xtls', 'reality', undefined, '', 'TLS'],
  },
  'vless-network': {
    kind: vless,
    base: { ...tls, flow: 'xtls-rprx-vision', 'ws-opts': ws },
    at: 'network',
    values: networks,
  },
  'vless-header': { kind: vless, base: tls, at: 'header', values: headers },
  'vless-host': { kind: vless, base: overWs, at: 'host', values: [host, null, ''] },
  'vless-flow': {
    kind: vless,
    base: tls,
    at: 'flow',
    values: ['xtls-rprx-vision', 'xtls-rprx-vision-udp443', 'xtls-rprx-direct', undefined],
    more: {
      'an unknown flow over ws': { ...overWs, flow: 'another' },
      'an unknown flow without TLS': { ...tls, security: 'none', flow: 'another' },
    },
  },
  'vless-reality-opts': {
    kind: vless,
    base: reality,
    at: 'reality-opts',
    values: [{ private_key: key, server_names: [host], short_ids: ['0123abcd'] }, { private_key: key }, undefined, {}],
  },
  'vless-public-key': {
    kind: vless,
    base: { ...reality, 'reality-opts': { short_ids: ['01'] } },
    at: 'reality-opts.public_key',
    values: ['made-up-public-key', undefined, '', 5],
    more: {
      'public_key and a private_key': {
        ...reality,
        'reality-opts': { private_key: key, public_key: 'made-up-public-key' },
      },
    },
  },
  'vless-server-names': {
    kind: vless,
    base: { ...reality, 'reality-opts': { private_key: key } },
    at: 'reality-opts.server_names',
    values: [['a.example.com', 'b.example.com'], undefined, ['', 'b.example.com'], 'a.example.com'],
  },
  'vless-short-ids': {
    kind: vless,
    base: { ...reality, 'reality-opts': { private_key: key, server_names: [host] } },
    at: 'reality-opts.short_ids',
    values: [['0123abcd', ''], undefined, ['', '0123abcd']],
  },
  'vless-ws-opts': {
    kind: vless,
    base: overWs,
    at: 'ws-opts',
    values: severalWs,
    more: twoWays('ws-opts', 'ws_opts', overWs, ws, second),
  },
  'vless-grpc-opts': {
    kind: vless,
    base: overGrpc,
    at: 'grpc-opts',
    values: [{ 'grpc-service-name': 'example' }, { serviceName: 'other' }, '', {}],
    more: twoWays('grpc-opts', 'grpc_opts', overGrpc, { 'grpc-service-name': 'one' }, { 'grpc-service-name': 'two' }),
  },
  'vless-servicename': {
    kind: vless,
    base: overGrpc,
    at: 'servicename',
    values: ['example', ''],
    unreadBy: ['clash', 'stash'],
  },
  'trojan-header': { kind: trojan, base: { ...port, host, network: 'ws' }, at: 'header', values: headers },
  'trojan-network': { kind: trojan, base: { ...port, host, 'ws-opts': ws }, at: 'network', values: networks },
  'trojan-host': {
    kind: trojan,
    base: port,
    at: 'host',
    values: [host, undefined, ''],
    more: { 'host and sni': { ...port, host, sni: 'sni.example.com' } },
  },
  'trojan-sni': { kind: trojan, base: port, at: 'sni', values: ['sni.example.com', ''], unreadBy: ['clash', 'stash'] },
  'trojan-ws-opts': {
    kind: trojan,
    base: { ...port, host, network: 'ws' },
    at: 'ws-opts',
    values: [...severalWs, undefined, {}],
  },
  'hysteria2-host': { kind: hysteria2, base: port, at: 'host', values: [host, undefined, ''] },
  'hysteria2-obfs': {
    kind: hysteria2,
    base: { ...port, host, Hy2Opts: { obfs_password: 'canary-obfs-1' } },
    at: 'Hy2Opts.obfs',
    values: ['salamander', 'gecko', 'another', undefined, ''],
  },
  'hysteria2-obfs-password': {
    kind: hysteria2,
    base: { ...port, host, Hy2Opts: { obfs: 'salamander' } },
    at: 'Hy2Opts.obfs_password',
    values: ['canary-obfs-2', undefined, ''],
  },
  'hysteria2-obfs-min-packet-size': {
    kind: hysteria2,
    base: { ...port, host, Hy2Opts: { obfs: 'gecko', obfs_password: 'canary-obfs-3' } },
    at: 'Hy2Opts.obfs_min_packet_size',
    values: [700, undefined],
    unreadBy: ['surge'],
  },
  'hysteria2-hop-interval': {
    kind: hysteria2,
    base: { ...port, host, Hy2Opts: { hop_ports: '20000-20100' } },
    at: 'Hy2Opts.hop_interval',
    values: [60, 5, 4, undefined],
  },
};

const isSettings = (value: unknown): value is Settings => typeof value === 'object' && value !== null;
/** The settings with this value at its place. */
function place(settings: Settings, [first = '', ...rest]: readonly string[], value: unknown): Settings {
  if (value === undefined) return settings;
  if (rest.length === 0) return { ...settings, [first]: value };
  const inner = settings[first] ?? {};
  if (!isSettings(inner)) throw new TypeError(`nothing can stand inside ${first}`);
  return { ...settings, [first]: place(inner, rest, value) };
}
/** How the recordings call a node with this value. */
function called(at: string, value: unknown): string {
  const path = at.replaceAll('.', '/');
  if (value === undefined) return `${path} is not there`;
  const written = JSON.stringify(value);
  return `${path} is ${written.length > 60 ? `${written.slice(0, 57)}...` : written}`;
}
const nodesOf = ({ kind, base, at, values, more = {} }: Theme): readonly SubscribedNode[] =>
  [
    ...values.map((value) => [called(at, value), place(base, at.split('.'), value)] as const),
    ...Object.entries(more),
  ].map(([name, settings]) => ({
    name,
    kind,
    server: 'node.example.com',
    settings: fromPhpJson(JSON.stringify(settings)),
  }));

/** The nodes of a file, each as it stands there. */
function pieces(format: string, file: string): readonly string[] {
  if (format !== 'surge') return (/^proxies:\n((?:[- ] .*\n)*)/m.exec(file)?.[1] ?? '').split(/^(?=- )/m);
  const [, rest = ''] = file.split('\n[Proxy]\n');
  return (rest.split('\n\n[')[0] ?? '').split('\n');
}
const nothing: Profile = { config: [], groupIndexes: [], groupConfig: [] };

const formats: readonly Format[] = [clash, stash, surge];
describe.each(formats)('$name writes as the old panel did', (format) => {
  const own = Object.entries(themes).filter(([, { unreadBy = [] }]) => !unreadBy.includes(format.name));
  test.each(own)('%s', (name, theme) => {
    const old = recorded(`${format.name === 'surge' ? 'sub-surge' : 'sub-clash'}/${format.name}/${name}`);
    const before = pieces(format.name, old.body.replaceAll(/\bnode-\d+\.example\.com/g, 'node.example.com'));
    const who = customer({
      port: 10_000 + old.customer,
      passwd: `canary-passwd-${old.customer}`,
      uuid: `ca9a4700-0000-4000-8000-${String(old.customer).padStart(12, '0')}`,
    });
    for (const node of nodesOf(theme)) {
      const subscription = { customer: who, nodes: [node], link: 'unused' };
      const file = format.profile === undefined ? format.write(subscription) : format.write(subscription, nothing);
      const [now = ''] = pieces(format.name, String(file));
      if (now !== '') expect(before).toContain(now);
      // the old panel left it out too
      else expect([node.name, before.filter((one) => one.includes(node.name))]).toEqual([node.name, []]);
    }
  });
});

test.each([
  [21_026, 'aes-192-gcm'],
  [21_027, 'aes-256-gcm'],
  [21_028, 'chacha20-ietf-poly1305'],
  [21_029, 'xchacha20-ietf-poly1305'],
  [21_030, 'rc4-md5'],
  [21_031, '2022-blake3-aes-128-gcm'],
  [21_032, ''],
  [21_033, 'AES-128-GCM'],
])('Surge gets Shadowsocks only with a method that it knows: customer %i has "%s"', (id, method) => {
  const old = recorded(`sub-request/credentials/surge-${id}`);
  expect(old.customer).toBe(id);
  const who = customer({ port: 10_000 + id, passwd: `canary-passwd-${id}`, method });
  const node = { name: 'Shadowsocks', kind: shadowsocks, server: 'node-85001.example.com', settings: {} };
  const [now = ''] = pieces('surge', String(surge.write({ customer: who, nodes: [node], link: 'unused' })));
  expect(now).toBe(pieces('surge', old.body).find((line) => line.startsWith('Shadowsocks = ')) ?? '');
});
