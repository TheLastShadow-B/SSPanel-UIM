import { secret } from '../canaries.ts';
import { all, every, node, type Config, type Theme, type ThemeNode } from './theme.ts';

// A node with the shared address goes to each customer with the address of the customer's entry group, but only if
// nothing else in it depends on the address. Each node here is one way through that decision.

const shared = 'entry.example.com';
export const entryConfig: Config = {
  entry_shared_domain: shared,
  entry_group_domains: { '1': 'one.example.com', '2': 'two.example.com', '255': 'last.example.com' },
};

const host = 'www.example.com';
const key = secret.realityKey(83);
const hostHeader = (...hosts: readonly string[]): Config => ({ request: { headers: { Host: hosts } } });
const entry = (name: string, kind: Parameters<typeof node>[1], config: Config, server = shared): ThemeNode =>
  node(name, kind, config, { server });

const vless = (name: string, config: Config): ThemeNode => entry(name, 'vless', config);
const vmess = (name: string, config: Config): ThemeNode => entry(name, 'vmess', config);
const trojan = (name: string, config: Config): ThemeNode => entry(name, 'trojan', config);

export const entryThemes: readonly Theme[] = [
  {
    number: 830,
    name: 'entry-each',
    about: 'nodes with the shared entry address, one for each reason to change the address or to leave it',
    formats: all,
    shows: ['entry-each'],
    config: entryConfig,
    nodes: [
      entry('Shadowsocks', 'shadowsocks', {}),
      entry('Shadowsocks, plugin is empty', 'shadowsocks', { plugin: '' }),
      entry('Shadowsocks, plugin is null', 'shadowsocks', { plugin: null }),
      entry('Shadowsocks with a plugin', 'shadowsocks', { plugin: 'obfs', plugin_option: { mode: 'http' } }),
      entry('Shadowsocks 2022', 'ss2022', {}),
      entry('TUIC with a host', 'tuic', { host }),
      entry('TUIC without a host', 'tuic', {}),
      entry('TUIC, host is empty', 'tuic', { host: '' }),
      entry('TUIC, host is a space', 'tuic', { host: ' ' }),
      entry('TUIC, host is a number', 'tuic', { host: 5 }),
      entry('Hysteria 2 with a host', 'hysteria2', { host }),
      entry('Hysteria 2 without a host', 'hysteria2', {}),
      entry('WireGuard', 'wireguard', { host }),
      trojan('Trojan with a host', { host }),
      trojan('Trojan without a host', {}),
      trojan('Trojan with sni alone', { sni: host }),
      trojan('Trojan, network is empty', { host, network: '' }),
      trojan('Trojan, network is none', { host, network: 'none' }),
      trojan('Trojan over ws', { host, network: 'ws' }),
      trojan('Trojan over grpc', { host, network: 'grpc' }),
      trojan('Trojan over ws, type in header is tcp', { host, network: 'ws', header: { type: 'tcp' } }),
      trojan('Trojan over tcp, type in header is http', { host, network: 'tcp', header: { type: 'http' } }),
      trojan('Trojan, network is a number', { host, network: 0 }),
      vmess('VMess', {}),
      vmess('VMess, network is empty', { network: '' }),
      vmess('VMess over ws', { host, network: 'ws' }),
      vmess('VMess, type in header is http', { host, network: 'tcp', header: { type: 'http' } }),
      vmess('VMess, type in header is null', { header: { type: null } }),
      vmess('VMess, type in header is empty', { header: { type: '' } }),
      vmess('VMess with TLS and a host', { security: 'tls', host }),
      vmess('VMess with TLS without a host', { security: 'tls' }),
      vmess('VMess with TLS and a Host in header', { security: 'tls', header: hostHeader(host) }),
      vmess('VMess with TLS, Host in header is empty', { security: 'tls', host, header: hostHeader('') }),
      vmess('VMess with TLS, a host and an empty sni', { security: 'tls', host, sni: '' }),
      vmess('VMess with TLS, a host and an sni', { security: 'tls', host, sni: 'sni.example.com' }),
      vmess('VMess with TLS, Host in ws-opts', { security: 'tls', host, 'ws-opts': { headers: { Host: host } } }),
      vmess('VMess with TLS, Host in ws-opts is empty', {
        security: 'tls',
        host,
        'ws-opts': { headers: { Host: '' } },
      }),
      vmess('VMess with TLS, Host in ws_opts is empty', { security: 'tls', host, ws_opts: { headers: { Host: '' } } }),
      vmess('VMess with TLS, sni wins over ws-opts', {
        security: 'tls',
        host,
        sni: 'sni.example.com',
        'ws-opts': { headers: { Host: '' } },
      }),
      vmess('VMess with xtls', { security: 'xtls' }),
      vmess('VMess with reality', { security: 'reality' }),
      vless('VLESS', {}),
      vless('VLESS over ws', { host, network: 'ws' }),
      vless('VLESS over grpc', { host, network: 'grpc', security: 'tls' }),
      vless('VLESS, type in header is http', { host, header: { type: 'http' } }),
      vless('VLESS with TLS and a host', { security: 'tls', host }),
      vless('VLESS with TLS without a host', { security: 'tls' }),
      vless('VLESS with TLS, Host in header is empty', { security: 'tls', host, header: hostHeader('') }),
      vless('VLESS with xtls and a host', { security: 'xtls', host }),
      vless('VLESS with xtls without a host', { security: 'xtls' }),
      vless('VLESS with REALITY and a server name', {
        security: 'reality',
        'reality-opts': { private_key: key, server_names: [host] },
      }),
      vless('VLESS with REALITY and a host alone', { security: 'reality', host, 'reality-opts': { private_key: key } }),
      vless('VLESS with REALITY, the server name is empty', {
        security: 'reality',
        host,
        'reality-opts': { private_key: key, server_names: [''] },
      }),
      entry('A kind that nobody knows', 'unknown', { host }),
      node('Settings that are a number', 'ss2022', '123', { server: shared }),
      entry('The address in capitals', 'trojan', { host }, 'ENTRY.Example.COM'),
      entry('A space behind the address', 'trojan', { host }, `${shared} `),
      entry('A dot behind the address', 'trojan', { host }, `${shared}.`),
      entry('Another address', 'trojan', { host }, 'node.example.com'),
    ],
  },
  {
    number: 831,
    name: 'entry-few',
    about: 'three nodes: one whose address changes, one that keeps the shared address, one with its own',
    formats: every,
    shows: ['entry-few'],
    config: entryConfig,
    nodes: [
      trojan('Moves', { host }),
      trojan('Stays', {}),
      entry('Of its own', 'trojan', { host }, 'node.example.com'),
    ],
  },
  {
    number: 832,
    name: 'entry-unread',
    about: 'nodes whose address changes, with an option that keeps it for other kinds and does not count for theirs',
    formats: ['clash'],
    shows: ['entry-unread'],
    config: entryConfig,
    nodes: [
      vless('VLESS with TLS, a host and an empty sni', { security: 'tls', host, sni: '' }),
      entry('Hysteria 2 with a host, network is ws', 'hysteria2', { host, network: 'ws' }),
    ],
  },
];
