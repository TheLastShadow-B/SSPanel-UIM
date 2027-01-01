import { createHash } from 'node:crypto';
import type { DynamicRate } from '@panel/core';

/** Keys that are the same in every run, and on both panels: nobody uses them but these containers. */
const bytesOf = (name: string, length: number): Buffer =>
  createHash('sha256').update(`made up: ${name}`).digest().subarray(0, length);

/** The name in the certificate that the run makes, which is what the nodes call themselves. */
export const certificateName = 'www.example.com';
/** The website that a node with REALITY pretends to be. */
export const borrowedName = 'reality.example.com';

const tls = { security: 'tls', host: certificateName };
const reality = (name: string) => ({
  security: 'reality',
  host: borrowedName,
  'reality-opts': {
    dest: `${borrowedName}:443`,
    server_names: [borrowedName],
    private_key: bytesOf(name, 32).toString('base64url'),
    short_ids: ['0123abcd'],
  },
});
const shadowsocks2022 = (method: string, key: string, length: 16 | 32) => ({
  method,
  server_key: bytesOf(key, length).toString('base64'),
  udp: true,
});

// The node reads some of these settings at the top, and the customers' apps read the same ones in a group of their own,
// so an operator writes both.
const webSocket = {
  network: 'ws',
  path: '/live',
  'ws-opts': { path: '/live', headers: { Host: certificateName } },
};
const upgrade = {
  network: 'httpupgrade',
  path: '/live',
  'ws-opts': { path: '/live', headers: { Host: certificateName }, 'v2ray-http-upgrade': true },
};
const grpc = { network: 'grpc', servicename: 'live', 'grpc-opts': { 'grpc-service-name': 'live' } };
const vision = { network: 'tcp', flow: 'xtls-rprx-vision' };

export interface TestNode {
  readonly id: number;
  readonly name: string;
  /** The number that the panel has for the protocol. */
  readonly sort: number;
  /** What the configuration of XrayR calls it. */
  readonly nodeType: 'Shadowsocks' | 'V2ray' | 'Vless' | 'Trojan' | 'Hysteria2';
  readonly settings: Readonly<Record<string, unknown>>;
  /** Who fetches through it. Clash, which is mihomo, reads the panel's file as it is; what it cannot do, Xray does. */
  readonly client: 'clash' | 'xray';
  /** How the traffic counts: always the same, or by the hour. */
  readonly rate: string | DynamicRate;
  /** In megabits per second; 0 is no limit. */
  readonly speedLimit: number;
  /** Listens on IPv6 as well. */
  readonly isOnIpv6: boolean;
}

type Written = readonly [
  name: string,
  sort: number,
  nodeType: TestNode['nodeType'],
  settings: Readonly<Record<string, unknown>>,
  more?: Partial<Pick<TestNode, 'client' | 'rate' | 'speedLimit' | 'isOnIpv6'>>,
];

const [shadowsocks, shadowsocksNew, tuic, wireguard, vmess, vless, trojan, hysteria2] = [0, 1, 2, 3, 11, 12, 14, 15];
const xray = { client: 'xray' } as const;

/** Every protocol with every way of transport that XrayR has for it. The names are in the file of the customers' apps. */
const written: readonly Written[] = [
  // the customer's own port and method are used here, and not those of the node: see customers.ts
  ['Shadowsocks', shadowsocks, 'Shadowsocks', { method: 'aes-128-gcm' }],
  ['Shadowsocks 2022 aes-128', shadowsocksNew, 'Shadowsocks', shadowsocks2022('2022-blake3-aes-128-gcm', 'a', 16)],
  [
    'Shadowsocks 2022 aes-256',
    shadowsocksNew,
    'Shadowsocks',
    { ...shadowsocks2022('2022-blake3-aes-256-gcm', 'b', 32), uot: true },
  ],
  ['VMess TCP', vmess, 'V2ray', { network: 'tcp' }, { rate: '0.50' }],
  [
    'VMess WebSocket TLS',
    vmess,
    'V2ray',
    { ...webSocket, ...tls },
    { rate: { curve: 'linear', highest: 3.2, highestAt: 20, lowest: 1.4, lowestAt: 7 } },
  ],
  ['VMess gRPC TLS', vmess, 'V2ray', { ...grpc, ...tls }],
  ['VMess HTTPUpgrade TLS', vmess, 'V2ray', { ...upgrade, ...tls }],
  ['VMess XHTTP TLS', vmess, 'V2ray', { network: 'xhttp', ...tls }, xray],
  ['VMess mKCP', vmess, 'V2ray', { network: 'mkcp' }, xray],
  ['VLESS TCP TLS Vision', vless, 'Vless', { ...vision, ...tls }, { rate: '1.33' }],
  ['VLESS TCP REALITY Vision', vless, 'Vless', { ...vision, ...reality('c') }],
  ['VLESS XHTTP REALITY', vless, 'Vless', { network: 'xhttp', ...reality('f') }, xray],
  ['VLESS gRPC REALITY', vless, 'Vless', { ...grpc, ...reality('d') }],
  // the other way to VLESS: the panel switches it on by a word in the settings
  ['VLESS WebSocket TLS', vless, 'V2ray', { ...webSocket, ...tls }],
  ['VLESS gRPC TLS', vless, 'Vless', { ...grpc, ...tls }],
  ['VLESS HTTPUpgrade TLS', vless, 'Vless', { ...upgrade, ...tls }],
  ['VLESS XHTTP TLS', vless, 'Vless', { network: 'xhttp', ...tls }, xray],
  // Xray refuses to send VLESS without TLS to an address that is not private
  ['VLESS mKCP TLS', vless, 'Vless', { network: 'mkcp', ...tls }, xray],
  ['Trojan TCP TLS', trojan, 'Trojan', { network: 'tcp', ...tls }, { isOnIpv6: true }],
  ['Trojan WebSocket TLS', trojan, 'Trojan', { ...webSocket, ...tls }, { speedLimit: 16 }],
  ['Trojan gRPC TLS', trojan, 'Trojan', { ...grpc, ...tls }],
  ['Trojan HTTPUpgrade TLS', trojan, 'Trojan', { ...upgrade, ...tls }],
  ['Trojan XHTTP TLS', trojan, 'Trojan', { network: 'xhttp', ...tls }, xray],
  ['Trojan mKCP TLS', trojan, 'Trojan', { network: 'mkcp', ...tls }, xray],
  ['Hysteria 2', hysteria2, 'Hysteria2', { host: certificateName }, { rate: '2.00' }],
  [
    'Hysteria 2 Salamander',
    hysteria2,
    'Hysteria2',
    {
      host: certificateName,
      Hy2Opts: { up_mbps: 200, down_mbps: 200, obfs: 'salamander', obfs_password: 'made-up-one' },
    },
  ],
  [
    'Hysteria 2 Gecko',
    hysteria2,
    'Hysteria2',
    { host: certificateName, Hy2Opts: { obfs: 'gecko', obfs_password: 'made-up-two' } },
  ],
];

/** Kinds of node that XrayR does not manage with this panel, or only says that it does. Each is tried by itself. */
export const unsupported = [
  {
    id: 91,
    name: 'Shadowsocks 2022 chacha20',
    sort: shadowsocksNew,
    nodeType: 'Shadowsocks',
    settings: shadowsocks2022('2022-blake3-chacha20-poly1305', 'e', 32),
  },
  {
    id: 92,
    name: 'VMess, with NodeType Vmess',
    sort: vmess,
    nodeType: 'Vmess',
    settings: { network: 'tcp' },
  },
  {
    id: 93,
    name: 'Shadowsocks, with NodeType Shadowsocks-Plugin',
    sort: shadowsocks,
    nodeType: 'Shadowsocks-Plugin',
    settings: { ...webSocket, ...tls },
  },
  { id: 94, name: 'TUIC', sort: tuic, nodeType: 'Tuic', settings: { host: certificateName } },
  { id: 95, name: 'WireGuard', sort: wireguard, nodeType: 'Wireguard', settings: {} },
] as const;

export const portOf = (id: number): number => 10_000 + id;

export const nodes: readonly TestNode[] = written.map(([name, sort, nodeType, settings, more], index) => {
  const id = index + 1;
  return {
    id,
    name,
    sort,
    nodeType,
    settings: { offset_port_node: String(portOf(id)), offset_port_user: String(portOf(id)), ...settings },
    client: 'clash',
    rate: '1.00',
    speedLimit: 0,
    isOnIpv6: false,
    ...more,
  };
});

export const serverOf = (id: number): string => `node-${id}.example.com`;

/** The node with this name; a name that is misspelt is a mistake in this tool. */
export function nodeCalled(name: string): TestNode {
  const found = nodes.find((node) => node.name === name);
  if (!found) throw new Error(`there is no node called ${name}`);
  return found;
}
