import type { nodeProtocols } from '@panel/contract';

type Protocol = (typeof nodeProtocols)[number];

/** What the numbers in the column `sort` stand for. */
const protocols: ReadonlyMap<number, Protocol> = new Map([
  [0, 'shadowsocks'],
  [1, 'shadowsocks_2022'],
  [2, 'tuic'],
  [3, 'wireguard'],
  [11, 'vmess'],
  [12, 'vless'],
  [14, 'trojan'],
  [15, 'hysteria2'],
]);

export const protocolOf = (number: number): Protocol => protocols.get(number) ?? 'unknown';
