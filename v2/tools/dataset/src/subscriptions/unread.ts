import { all, clashes, every, node, type Config, type Json, type Theme } from './theme.ts';

// Options that a kind of node does not read in a format, though another kind or another format does. They stay behind
// when somebody changes the kind of a node, or are written out of habit. The node looks as if they were not there.

const host = 'www.example.com';
const sni = 'sni.example.com';
const vision = 'xtls-rprx-vision';
const port: Config = { offset_port_node: 443 };
const usual: Config = { ...port, host };
const tls: Config = { network: 'tcp', security: 'tls' };
const overWs: Config = { ...usual, network: 'ws', 'ws-opts': { path: '/live', headers: { Host: 'cdn.example.com' } } };

/** The customers of these nodes have aes-128-gcm. */
const methods: readonly (readonly [says: string, method?: Json])[] = [
  ['without a method'],
  ['method is aes-256-gcm', 'aes-256-gcm'],
  ['method is empty', ''],
  ['method is null', null],
  ['method is a number', 5],
  ['method is a list', ['aes-256-gcm']],
];

export const unreadThemes: readonly Theme[] = [
  {
    number: 891,
    name: 'unread-insecure',
    about: 'allow_insecure of Hysteria 2 and TUIC, which Clash and Stash do not read',
    formats: clashes,
    shows: ['unread-insecure'],
    nodes: [true, false].flatMap((allow_insecure) => [
      node(`Hysteria 2, allow_insecure is ${allow_insecure}`, 'hysteria2', { ...usual, allow_insecure }),
      node(`TUIC, allow_insecure is ${allow_insecure}`, 'tuic', { ...usual, allow_insecure }),
    ]),
  },
  {
    number: 892,
    name: 'unread-ports',
    about: 'a Shadowsocks node with the two ports of the other kinds: the port is still that of the customer',
    formats: all,
    shows: ['unread-ports'],
    nodes: [node('Shadowsocks with both ports', 'shadowsocks', { offset_port_node: 9443, offset_port_user: 8443 })],
  },
  {
    number: 893,
    name: 'unread-options',
    about: 'options of other kinds: sni, security, flow, fingerprint and plugin where they do not count',
    formats: all,
    shows: ['unread-options'],
    nodes: [
      node('VLESS, host and sni', 'vless', { ...usual, ...tls, sni }),
      node('VLESS, sni without host', 'vless', { ...port, ...tls, sni }),
      node('TUIC, host and sni', 'tuic', { ...usual, sni }),
      node('TUIC, sni without host', 'tuic', { ...port, sni }),
      node('Hysteria 2, host and sni', 'hysteria2', { ...usual, sni }),
      node('Hysteria 2, sni without host', 'hysteria2', { ...port, sni }),
      node('Trojan, security is reality', 'trojan', { ...usual, security: 'reality' }),
      node('Trojan with flow', 'trojan', { ...usual, flow: vision }),
      node('VMess with flow', 'vmess', { ...usual, ...tls, flow: vision }),
      node('VMess with fingerprint', 'vmess', { ...usual, ...tls, fingerprint: 'safari' }),
      node('Shadowsocks 2022 with a plugin', 'ss2022', {
        ...port,
        plugin: 'obfs',
        plugin_option: { mode: 'http', host },
      }),
    ],
  },
  {
    number: 894,
    name: 'unread-header',
    about: 'type http in header, over ws: only over tcp does it keep a node out of Surge',
    formats: ['surge'],
    shows: ['unread-header'],
    nodes: [
      node('VMess over ws, type in header is http', 'vmess', { ...overWs, security: 'tls', header: { type: 'http' } }),
      node('VLESS over ws, type in header is http', 'vless', { ...overWs, security: 'tls', header: { type: 'http' } }),
    ],
  },
  {
    number: 895,
    name: 'unread-method',
    about: 'the method of a Shadowsocks node, which does not count: it is the one of the customer',
    formats: every,
    shows: ['unread-method'],
    nodes: methods.map(([says, method]) =>
      node(`Shadowsocks, ${says}`, 'shadowsocks', method === undefined ? {} : { method }),
    ),
  },
];
