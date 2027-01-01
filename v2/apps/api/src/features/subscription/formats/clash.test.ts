import {
  fromPhpJson,
  isPhpArray,
  phpAt,
  toPhpJson,
  type PhpArrayValue,
  type PhpKey,
  type PhpValue,
} from '@panel/legacy';
import { expect, test } from 'vitest';
import type { Profile, SubscribedNode } from '../format.ts';
import { customer } from '../testing.ts';
import { clash, clashConfig } from './clash.ts';

const empty: Profile = { config: [], groupIndexes: [], groupConfig: [] };
const node = (kind: number, settings = '{}', name = 'n'): SubscribedNode => ({
  name,
  kind,
  server: 'node.example.com',
  settings: fromPhpJson(settings),
});
const subscription = (...nodes: readonly SubscribedNode[]) => ({ customer: customer(), nodes, link: 'unused' });

/** The one proxy that a node becomes, as JSON, or undefined when it is left out. */
function proxy(kind: number, settings?: string): string | undefined {
  const found = phpAt(clashConfig(subscription(node(kind, settings)), empty), 'proxies', 0);
  return found === null ? undefined : toPhpJson(found);
}
/** One field of it. */
const field = (kind: number, settings: string, ...path: readonly (string | number)[]): PhpValue =>
  phpAt(clashConfig(subscription(node(kind, settings)), empty), 'proxies', 0, ...path);

const [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan, hysteria2] = [0, 1, 2, 11, 12, 14, 15];
const every = [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan, hysteria2];

test('a certificate that nobody checks is said by three kinds; Hysteria 2 always checks, and TUIC says nothing', () => {
  const settings = '{"allow_insecure":true}';
  for (const kind of [trojan, vmess, vless]) expect(field(kind, settings, 'skip-cert-verify')).toBe(true);
  expect(field(hysteria2, settings, 'skip-cert-verify')).toBe(false);
  for (const kind of [tuic, shadowsocks, shadowsocks2022]) {
    expect(proxy(kind, settings)).toBe(proxy(kind));
    expect(proxy(kind)).not.toContain('skip-cert-verify');
  }
});

test('Shadowsocks has the port of the customer, and every other kind that of the node', () => {
  for (const kind of every) {
    const [both, one, none] = kind === shadowsocks ? [10_007, 10_007, 10_007] : [2, 1, 443];
    expect(field(kind, '{"offset_port_node":1,"offset_port_user":"2"}', 'port')).toBe(both);
    expect(field(kind, '{"offset_port_node":1,"offset_port_user":null}', 'port')).toBe(one);
    expect(field(kind, '{}', 'port')).toBe(none);
  }
});

test.each([
  [vless, 'sni'],
  [tuic, 'sni'],
  [hysteria2, 'sni'],
  [vmess, 'sni'],
  [trojan, 'sni'],
  [trojan, 'security'],
  [trojan, 'flow'],
  [trojan, 'fingerprint'],
  [trojan, 'encryption'],
  [vmess, 'flow'],
  [vmess, 'fingerprint'],
  [vmess, 'servicename'],
  [vmess, 'reality-opts'],
  [shadowsocks2022, 'plugin'],
  [shadowsocks2022, 'host'],
  [shadowsocks, 'method'],
  [shadowsocks, 'host'],
  [shadowsocks, 'server_key'],
  [tuic, 'udp'],
  [hysteria2, 'udp'],
])('kind %i does not look at %s', (kind, option) => {
  for (const value of ['"xtls-rprx-vision"', '"reality"', 'false', '{"private_key":"x"}']) {
    expect(proxy(kind, `{"${option}":${value}}`)).toBe(proxy(kind));
  }
});

test('a private key of REALITY can be written in both alphabets, with and without = at the end', () => {
  // PHP's sodium_crypto_scalarmult_base() gave the public key of these made-up bytes
  const bytes = Buffer.from('fbefbe'.repeat(10) + 'fbff', 'hex');
  const [standard, url] = [bytes.toString('base64'), bytes.toString('base64url')];
  expect([standard.includes('+'), standard.endsWith('='), url.includes('-')]).toEqual([true, true, true]);
  const keyOf = (key: string): PhpValue =>
    field(
      vless,
      JSON.stringify({ security: 'reality', 'reality-opts': { private_key: key, public_key: 'other' } }),
      'reality-opts',
      'public-key',
    );
  const found = [standard, url, standard.replaceAll('=', ''), `${url}=`].map(keyOf);
  expect(new Set(found)).toEqual(new Set(['9LiUG6h2UaeHt_V3vmkrS70jdxHKdcJoQ-mHu2ULa0s']));
  // a key that is none gives way to the public key that somebody wrote down
  expect(keyOf('none')).toBe('other');
});

test('a REALITY node without a key is left out, also of the groups', () => {
  expect(proxy(vless, '{"security":"reality"}')).toBeUndefined();
  const groups = { config: [], groupIndexes: [0], groupConfig: { 'proxy-groups': [{ name: 'g' }] } };
  const nodes = [node(vless, '{"security":"reality"}', 'left out'), node(3, '{}', 'unknown'), node(trojan)];
  expect(phpAt(clashConfig(subscription(...nodes), groups), 'proxy-groups', 0, 'proxies')).toEqual(['n']);
});

test('settings that are no list count as none, and a method that is no text fails', () => {
  for (const kind of every) {
    for (const settings of ['null', '7', '"text"', 'no JSON', '[]']) expect(proxy(kind, settings)).toBe(proxy(kind));
  }
  expect(() => proxy(shadowsocks2022, '{"method":1}')).toThrow('the method in the settings of the node is not a text');
  expect(proxy(shadowsocks2022, '{"method":"aes-128-gcm"}')).toBeUndefined();
});

test('where a list was expected and a text stands, its first byte counts, and half of a character fails', () => {
  const nodeWith = (names: string): SubscribedNode =>
    node(vless, `{"security":"reality","reality-opts":{"public_key":"k","server_names":"${names}"}}`);
  const write = (names: string): string =>
    clash.profile === undefined ? '' : clash.write(subscription(nodeWith(names)), empty);
  expect(write('www.example.com')).toContain('  servername: w\n');
  expect(() => write('名')).toThrow('UTF-8');
});

test('Hysteria 2: the speeds, the hiding and the ports are written only when they are there', () => {
  const plain = proxy(hysteria2);
  for (const options of ['{"up_mbps":0,"down_mbps":"-1"}', '{"obfs":"gecko"}', '{"hop_ports":" "}', '"text"']) {
    expect([options, proxy(hysteria2, `{"Hy2Opts":${options}}`)]).toEqual([options, plain]);
  }
  const all =
    '{"up_mbps":"100 Mbps","down_mbps":"fast","obfs":"gecko","obfs_password":0,"obfs_max_packet_size":"9","hop_ports":"1 - 2","hop_interval":2}';
  expect(proxy(hysteria2, `{"Hy2Opts":${all}}`)).toBe(
    `${plain?.slice(0, -1) ?? ''},"up":100,"down":0,"obfs":"gecko","obfs-password":0,"obfs-min-packet-size":600,` +
      '"obfs-max-packet-size":9,"ports":"1-2","hop-interval":5}',
  );
});

function array(json: string): PhpArrayValue {
  const value = fromPhpJson(json);
  if (!isPhpArray(value)) throw new TypeError(`${json} is no array`);
  return value;
}
const profile = (config: string, groupIndexes: readonly PhpKey[], groups: string): Profile => ({
  config: array(config),
  groupIndexes,
  groupConfig: array(groups),
});

test('the names of the nodes go into the groups that the profile names, which stays as it is for the next customer', () => {
  const from = profile('{"a":1}', [0, 'x', 0, 5], '{"proxy-groups":[{"proxies":["DIRECT"]}],"a":2}');
  const before = toPhpJson(from.groupConfig);
  const nodes = [node(shadowsocks, '{}', 'one'), node(shadowsocks, '{}', 'two')];
  for (let i = 0; i < 2; i++) {
    const config = clashConfig(subscription(...nodes), from);
    expect([...config].map(([key]) => key)).toEqual(['a', 'proxies', 'proxy-groups']);
    expect(toPhpJson(config.get('proxy-groups') ?? null)).toBe(
      '{"0":{"proxies":["DIRECT","one","one","two","two"]},"x":{"proxies":["one","two"]},"5":{"proxies":["one","two"]}}',
    );
  }
  expect(toPhpJson(from.groupConfig)).toBe(before);
  expect(toPhpJson(clashConfig(subscription(node(3)), from))).toBe(
    '{"a":2,"proxies":[],"proxy-groups":[{"proxies":["DIRECT"]}]}',
  );
  // without a group that they go into, the nodes add none
  expect(toPhpJson(clashConfig(subscription(node(3), ...nodes), profile('{}', [], '{"a":1}')))).toMatch(
    /^\{"proxies":\[.*"name":"two".*\],"a":1\}$/,
  );
  const wrong = profile('{}', [0], '{"proxy-groups":["text"]}');
  expect(() => clashConfig(subscription(...nodes), wrong)).toThrow('something else');
});

test('where the profile has nothing for the groups, null or false, they begin there, and anything else fails', () => {
  // PHP was asked what it makes of `$config['proxy-groups'][0]['proxies'][] = 'n'` for each of these
  const groups = (json: string): PhpValue =>
    clashConfig(subscription(node(trojan)), profile('{}', [0], json)).get('proxy-groups') ?? null;
  for (const empty of ['[]', 'null', 'false', '[null]', '[false]', '[{"proxies":null}]', '[{"proxies":false}]']) {
    expect([empty, toPhpJson(groups(`{"proxy-groups":${empty}}`))]).toEqual([empty, '[{"proxies":["n"]}]']);
  }
  for (const wrong of ['true', '""', '[true]', '[{"proxies":true}]']) {
    expect(() => groups(`{"proxy-groups":${wrong}}`)).toThrow('something else');
  }
});
