import { fromPhpJson, isPhpArray, PhpEncodeError, type PhpArrayValue, type PhpKey } from '@panel/legacy';
import { expect, test } from 'vitest';
import type { Profile, SubscribedNode } from '../format.ts';
import { customer } from '../testing.ts';
import { clash } from './clash.ts';
import { stash } from './stash.ts';

const array = (json: string): PhpArrayValue => {
  const value = fromPhpJson(json);
  if (!isPhpArray(value)) throw new TypeError(`${json} is no array`);
  return value;
};
const profile = (config = '{}', groupIndexes: readonly PhpKey[] = [], groups = '{}'): Profile => ({
  config: array(config),
  groupIndexes,
  groupConfig: array(groups),
});
const node = (kind: number, settings = '{}', name = 'node'): SubscribedNode => ({
  name,
  kind,
  server: 'node.example.com',
  settings: fromPhpJson(settings),
});
const file = (format: typeof stash, nodes: readonly SubscribedNode[], around = profile()): string =>
  String(format.write({ customer: customer(), nodes, link: 'unused' }, around));
/** The lines of the file about the only node. */
const linesOf = (kind: number, settings?: string): readonly string[] =>
  file(stash, [node(kind, settings)])
    .split('\n')
    .filter((line) => /^[- ] /.test(line))
    .map((line) => line.slice(2));

const [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan, hysteria2] = [0, 1, 2, 11, 12, 14, 15];

test('Hysteria 2 is written in the words of Stash: auth, up-speed and down-speed', () => {
  const plain = [
    'name: node',
    'type: hysteria2',
    'server: node.example.com',
    'port: 443',
    'auth: passwd-7',
    'sni: ""',
    'skip-cert-verify: false',
  ];
  expect(linesOf(hysteria2)).toEqual(plain);
  const options =
    '{"up_mbps":"100 Mbps","down_mbps":"fast","obfs":"gecko","obfs_password":0,"obfs_max_packet_size":"9","hop_ports":"1 - 2","hop_interval":2}';
  expect(linesOf(hysteria2, `{"Hy2Opts":${options}}`)).toEqual([
    ...plain,
    'up-speed: 100',
    'down-speed: 0',
    'obfs: gecko',
    'obfs-password: 0',
    'obfs-min-packet-size: 600',
    'obfs-max-packet-size: 9',
    'ports: 1-2',
    'hop-interval: 5',
  ]);
  for (const nothing of ['{"up_mbps":0,"down_mbps":"-1"}', '{"obfs":"salamander"}', '{"hop_ports":" "}', '"text"']) {
    expect([nothing, linesOf(hysteria2, `{"Hy2Opts":${nothing}}`)]).toEqual([nothing, plain]);
  }
});

// Not a rule: Stash may get names of its own for these too. Then this test changes, and says why.
test('every other kind is written as for Clash today', () => {
  const everything = {
    offset_port_user: '8443',
    udp: 0,
    plugin: 'obfs',
    plugin_option: { mode: 'http', nothing: {} },
    method: '2022-blake3-aes-256-gcm',
    server_key: 'key-of-the-node',
    uot: 1,
    host: 'host.example.com',
    header: { type: 'ws', request: { headers: { Host: ['header.example.com'] } } },
    congestion_control: 'cubic',
    encryption: 'none',
    allow_insecure: '1',
    'ws-opts': { path: '/' },
    h2_opts: { path: '/2' },
    http_opts: {},
    'grpc-opts': { 'grpc-service-name': 'g' },
    flow: 'xtls-rprx-vision',
    fingerprint: 'safari',
    'reality-opts': { public_key: 'public', server_names: ['www.example.com'], short_ids: [7] },
  };
  const variants: readonly object[] = [
    {},
    { ...everything, network: 'httpupgrade', security: 'tls' },
    { ...everything, network: 'tcp', security: 'reality' },
  ];
  for (const kind of [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan]) {
    for (const settings of variants.map((variant) => JSON.stringify(variant))) {
      const nodes = [node(kind, settings)];
      expect(file(stash, nodes)).toContain('name: node\n');
      expect(file(stash, nodes)).toBe(file(clash, nodes));
    }
  }
});

test('Shadowsocks has the method and the port of the customer, whatever the node says', () => {
  const lines = linesOf(shadowsocks, '{"method":"none","port":1,"offset_port_user":2}');
  expect(lines).toEqual(linesOf(shadowsocks));
  expect(lines).toEqual(expect.arrayContaining(['cipher: aes-128-gcm', 'port: 10007']));
});

test('what is off is written as off, and an empty option as an empty list', () => {
  expect(linesOf(shadowsocks, '{"udp":false,"plugin_option":{}}')).toEqual(
    expect.arrayContaining(['udp: false', 'plugin-opts: []']),
  );
  expect(linesOf(vless, '{"udp":"0","ws-opts":{}}')).toEqual(expect.arrayContaining(['udp: false', 'ws-opts: []']));
});

test('where a list was expected and a text stands, its first byte counts, and half of a character fails', () => {
  const reality = (value: string) =>
    `{"security":"reality","reality-opts":{"public_key":"k","server_names":${value},"short_ids":${value}}}`;
  const header = (value: string) => `{"header":{"request":{"headers":{"Host":${value}}}}}`;
  expect(linesOf(vless, reality('"www"'))).toEqual(expect.arrayContaining(['servername: w', '  short-id: w']));
  expect(linesOf(vmess, header('"www"'))).toContain('servername: w');
  expect(() => linesOf(vless, reality('"香港"'))).toThrow(PhpEncodeError);
  for (const kind of [vmess, vless]) expect(() => linesOf(kind, header('"香港"'))).toThrow(PhpEncodeError);
  expect(() => linesOf(trojan, header('"香港"'))).not.toThrow();
});

test('the nodes stand in their order, and each of them in every group that the profile names', () => {
  const nodes = [node(trojan, '{}', 'b'), node(hysteria2, '{}', 'a'), node(3, '{}', 'unknown')];
  const around = profile(
    '{"mode":"rule","rules":["old"]}',
    [0, 'x'],
    '{"proxy-groups":[{"proxies":["DIRECT"]}],"rules":["MATCH,a"]}',
  );
  const written = file(stash, nodes, around);
  expect([...written.matchAll(/^- name: (.*)$/gm)].map(([, name]) => name)).toEqual(['b', 'a']);
  expect(written.slice(0, written.indexOf('proxies:'))).toBe('---\nmode: rule\nrules:\n- MATCH,a\n');
  expect(written.slice(written.indexOf('proxy-groups:'))).toBe(
    'proxy-groups:\n  0:\n    proxies:\n    - DIRECT\n    - b\n    - a\n  x:\n    proxies:\n    - b\n    - a\n...\n',
  );
});
