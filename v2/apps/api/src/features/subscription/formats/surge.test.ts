import { fromPhpJson } from '@panel/legacy';
import { expect, test } from 'vitest';
import type { SubscribedNode } from '../format.ts';
import { customer } from '../testing.ts';
import { surge } from './surge.ts';

// Every line here was printed by the old panel for the same node, see docs/recordings.md.

const node = (kind: number, settings = '{}', name = 'n'): SubscribedNode => ({
  name,
  kind,
  server: 'node.example.com',
  settings: fromPhpJson(settings),
});
const write = (...nodes: readonly SubscribedNode[]): string | Uint8Array =>
  surge.write({ customer: customer(), nodes, link: 'https://sub.example.com/sub/token-7' });

/** What the file has in this section. */
function section(name: string, file: string | Uint8Array): string {
  const [, rest = ''] = String(file).split(`\n[${name}]\n`);
  return rest.split('\n\n[')[0] ?? '';
}
/** The line of the only node behind its address, or undefined when it is left out. */
const line = (kind: number, settings?: string): string | undefined =>
  /^n = (.*)$/.exec(section('Proxy', write(node(kind, settings))))?.[1]?.replace(' node.example.com,', '');

const [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan, hysteria2] = [0, 1, 2, 11, 12, 14, 15];
const every = [shadowsocks, shadowsocks2022, tuic, vmess, vless, trojan, hysteria2];
const uuid = '00000000-0000-4000-8000-000000000007';

test('without a node the file is whole, and every group goes past the nodes', () => {
  const file = String(write());
  expect(file.split('\n').slice(0, 3)).toEqual([
    '#!MANAGED-CONFIG https://sub.example.com/sub/token-7/surge interval=43200 strict=true',
    '',
    '[General]',
  ]);
  expect(file).toContain('\n\n[Proxy]\n\n\n[Proxy Group]\n');
  expect(section('Proxy Group', file).split('\n')).toEqual([
    'Default Routing = select, Global, DIRECT, REJECT',
    'Global = select, DIRECT',
    'HK = select, DIRECT',
    'JP = select, DIRECT',
    'US = select, DIRECT',
    'TW = select, DIRECT',
    'Apple & MS = select, Default Routing, Global, DIRECT',
    'AI Services = select, DIRECT',
  ]);
  expect(file.endsWith('\nFINAL,Default Routing,dns-failed\n')).toBe(true);
});

test.each([
  [shadowsocks, 'ss, 10007, encrypt-method=aes-128-gcm, password=passwd-7, udp-relay=true'],
  [
    shadowsocks2022,
    'ss, 443, encrypt-method=2022-blake3-aes-128-gcm, password=NjgzYzg4ODVhMjA0MGQ2Yw==, udp-relay=true',
  ],
  [tuic, `tuic-v5, 443, uuid=${uuid}, password=passwd-7, skip-cert-verify=false`],
  [vmess, `vmess, 443, username=${uuid}, vmess-aead=true, ws=false, tls=false, udp-relay=true`],
  [vless, `vless, 443, username=${uuid}`],
  [trojan, `trojan, 443, password=${uuid}, skip-cert-verify=false, udp-relay=true`],
  [hysteria2, 'hysteria2, 443, password=passwd-7, skip-cert-verify=false'],
  [3, undefined],
  [99, undefined],
])('a node of kind %i without settings', (kind, expected) => {
  for (const settings of ['{}', 'null', '7', '"text"', 'no JSON', '[1]']) {
    expect([settings, line(kind, settings)]).toEqual([settings, expected]);
  }
});

test('the port is written as it stands in the settings, and is that of the customer for Shadowsocks alone', () => {
  for (const kind of every) {
    const own = (port: string) => (kind === shadowsocks ? '10007' : port);
    for (const [settings, port] of [
      ['{"offset_port_node":1,"offset_port_user":"2"}', '2'],
      ['{"offset_port_node":1,"offset_port_user":null}', '1'],
      ['{"offset_port_user":" 8443abc "}', ' 8443abc '],
      ['{"offset_port_user":8443.0}', '8443'],
      ['{"offset_port_user":false}', ''],
      ['{"offset_port_user":[8443]}', 'Array'],
    ] as const) {
      expect(line(kind, settings)).toMatch(new RegExp(`^[a-z0-9-]+, ${own(port)}, `));
    }
  }
});

test('false counts as a name, of which nothing is printed; an empty text and null do not', () => {
  const tls = '"security":"tls"';
  const plugin = (host: string) => `{"plugin":"obfs","plugin_option":{"mode":"http","host":${host}}}`;
  const nothing = 'nothing';
  const values = (settings: (value: string) => string, kind: number, start: string) =>
    ['false', '""', 'null', '[1]', '1.50'].map((value) => {
      const found = line(kind, settings(value))
        ?.split(', ')
        .find((part) => part.startsWith(start));
      return found?.slice(start.length) ?? nothing;
    });
  const written = ['', nothing, nothing, 'Array', '1.5'];
  expect(values(plugin, shadowsocks, 'obfs-host=')).toEqual(written);
  for (const kind of [trojan, vless, hysteria2]) {
    expect(values((value) => `{${tls},"host":${value}}`, kind, 'sni=')).toEqual(written);
  }
  expect(values((value) => `{${tls},"sni":${value}}`, vmess, 'sni=')).toEqual(written);
  // where the old panel makes a text of it first, false is empty
  const textFirst = [nothing, nothing, nothing, 'Array', '1.5'];
  expect(values((value) => `{${tls},"host":${value}}`, vmess, 'sni=')).toEqual(textFirst);
  for (const kind of [vmess, vless]) {
    expect(values((value) => `{"network":"ws","path":${value}}`, kind, 'ws-path=')).toEqual(textFirst);
    expect(values((value) => `{"network":"ws","host":${value}}`, kind, 'ws-headers=Host:')).toEqual(textFirst);
  }
  // Trojan writes what is there, also when it is empty
  const there = ['', '', nothing, 'Array', '1.5'];
  expect(values((value) => `{"network":"ws","ws-opts":{"path":${value}}}`, trojan, 'ws-path=')).toEqual(there);
  // and the name of TUIC has to be a text
  expect(values((value) => `{"host":${value}}`, tuic, 'sni=')).toEqual(Array.from(written, () => nothing));
});

test('two kinds read a switch by its word, and two by whether anything stands there', () => {
  const skips = (kind: number, value: string) =>
    line(kind, `{"security":"tls","allow_insecure":${value}}`)?.includes('skip-cert-verify=true');
  for (const [value, byWord, byContent] of [
    ['true', true, true],
    ['1.0', true, true],
    ['" Yes\\n"', true, true],
    ['"ON"', true, true],
    ['"\\u000b1"', true, true],
    ['"1\\u000b"', true, true],
    ['"V1"', false, true],
    ['"1V"', false, true],
    ['"not on"', false, true],
    ['"false"', false, true],
    ['"off"', false, true],
    ['2', false, true],
    ['[1]', false, true],
    ['"yes\\f"', false, true],
    ['"ye\u017f"', false, true],
    ['"0"', false, false],
    ['[]', false, false],
    ['null', false, false],
  ] as const) {
    for (const kind of [tuic, vless]) expect([value, kind, skips(kind, value)]).toEqual([value, kind, byWord]);
    for (const kind of [vmess, trojan, hysteria2]) {
      expect([value, kind, skips(kind, value)]).toEqual([value, kind, byContent]);
    }
  }
});

test('a text where a list of names was expected gives its first byte, which can be half of a character', () => {
  expect(line(vless, '{"security":"tls","header":{"request":{"headers":{"Host":"www.example.com"}}}}')).toContain(
    'sni=w,',
  );
  const file = write(
    node(vless, '{"security":"tls","header":{"request":{"headers":{"Host":"香港"}}}}', '香港'),
    node(shadowsocks),
  );
  const start = `\n[Proxy]\n香港 = vless, node.example.com, 443, username=${uuid}, tls=true, sni=`;
  const bytes = Buffer.concat([Buffer.from(start), Buffer.of(0xe9), Buffer.from(', skip-cert-verify=false\nn = ss')]);
  expect(Buffer.from(file).includes(bytes)).toBe(true);
  expect(String(file)).toContain('\nn = ss, node.example.com, 10007, ');
  expect(String(file)).toContain('\nHK = select, 香港\n');
});

test('VLESS: Vision on encrypted TCP alone, and another flow there keeps the node out', () => {
  const start = `vless, 443, username=${uuid}`;
  const end = 'tls=true, skip-cert-verify=false';
  const settings = (network: string, flow: string, security = 'tls') =>
    JSON.stringify({ network: network === 'true' ? true : network, flow, security });
  expect(line(vless, settings('tcp', 'xtls-rprx-vision'))).toBe(`${start}, flow=xtls-rprx-vision, ${end}`);
  expect(line(vless, settings('tcp', 'other'))).toBeUndefined();
  expect(line(vless, settings('tcp', 'other', 'none'))).toBe(start);
  expect(line(vless, settings('ws', 'other'))).toBe(`${start}, ws=true, ${end}`);
  // PHP takes true for the first network that it compares with, and then not for TCP
  expect(line(vless, settings('true', 'other'))).toBe(`${start}, ${end}`);
});

test('Hysteria 2: a way of hiding that Surge does not know keeps the node out, but only when there is a password', () => {
  const start = 'hysteria2, 443, password=passwd-7, ';
  const end = 'skip-cert-verify=false';
  const own = (options: string) => line(hysteria2, `{"Hy2Opts":${options}}`);
  expect(own('{"obfs":"other","obfs_password":"p"}')).toBeUndefined();
  expect(own('{"obfs":false,"obfs_password":"p"}')).toBeUndefined();
  for (const none of ['{"obfs":"other"}', '{"obfs":"other","obfs_password":""}', '"text"', '{"down_mbps":-1}']) {
    expect(own(none)).toBe(start + end);
  }
  const all =
    '{"obfs":"gecko","obfs_password":false,"down_mbps":"99.9 Mbps","hop_ports":"1 - 2, 3,4","hop_interval":4.9}';
  expect(own(all)).toBe(
    `${start}gecko-password=, download-bandwidth=99, port-hopping="1-2;3;4", port-hopping-interval=5, ${end}`,
  );
});

test('a name belongs to the first region that it tells, and nothing in it is changed', () => {
  const names = ['US HK', 'JP US', '台湾, US', 'TW, "a" = b', 'RUSSIA', '🇨🇭🇰🇷', 'hk', '日本\n[Rule]', 'US HK'];
  const file = write(...names.map((name) => node(hysteria2, '{}', name)), node(3, '{}', 'HK left out'));
  for (const name of names) {
    expect(file).toContain(`\n${name} = hysteria2, node.example.com, 443, password=passwd-7, skip-cert-verify=false\n`);
  }
  expect(file).toContain(
    [
      'Global = select, HK, US, JP, TW',
      'HK = select, US HK, 🇨🇭🇰🇷, US HK',
      'JP = select, JP US, 日本\n[Rule]',
      'US = select, 台湾, US, RUSSIA',
      'TW = select, TW, "a" = b',
      'Apple & MS = select, Default Routing, Global, DIRECT',
      'AI Services = select, US, JP',
    ].join('\n'),
  );
  expect(file).not.toContain('left out');
});

test('the options of a plugin are split at the first = alone, as explode() with a limit of two does', () => {
  const given = (options: string) => line(shadowsocks, JSON.stringify({ plugin: 'obfs', plugin_option: options }));
  expect(given('obfs=http;obfs-host=a=b')).toContain(', obfs=http, obfs-host=a=b, ');
  // so the mode is `http=` here, which is none
  expect(given('obfs=http=;obfs-host=a')).toBeUndefined();
});
