import { realityPublicKey, shadowsocks2022Key } from '@panel/core';
import {
  isPhpArray,
  phpAppend,
  phpAt,
  phpBool,
  phpFirst,
  phpInt,
  phpIsPositive,
  phpMapOf,
  phpMerge,
  phpText,
  toPhpYaml,
  type PhpKey,
  type PhpMap,
  type PhpValue,
} from '@panel/legacy';
import type { Customer } from '../customer.ts';
import type { Format, Profile, SubscribedNode, Subscription } from '../format.ts';

type Proxy = Readonly<Record<string, PhpValue>>;
type Read = (...path: readonly (string | number)[]) => PhpValue;

/** `(string) $value` of a setting that stands in no list, so that it is text and not a single byte. */
function textOf(value: PhpValue): string {
  const text = phpText(value);
  if (typeof text !== 'string') throw new TypeError('a setting of the node is half of a character');
  return text;
}

/** The port that the customer connects to, which can be another one than the node listens on. */
const portOf = (at: Read): PhpValue => phpInt(phpFirst(at('offset_port_user'), at('offset_port_node'), 443));
const hasUdp = (at: Read): boolean => phpBool(phpFirst(at('udp'), true));
/** The first name in the header, or else the one of the node. */
const headerHost = (at: Read): PhpValue => phpFirst(at('header', 'request', 'headers', 'Host', 0), at('host'), '');
/** Both ways of writing the name of a group of settings. */
const options = (at: Read, kind: string): PhpValue => phpFirst(at(`${kind}-opts`), at(`${kind}_opts`));
/** Clash knows an upgrade of HTTP as a kind of WebSocket. */
const networkOf = (network: PhpValue): PhpValue => (network === 'httpupgrade' ? 'ws' : network);

type Writer = (customer: Customer, node: SubscribedNode, at: Read) => Proxy | undefined;

const shadowsocks: Writer = (customer, { name, server }, at) => ({
  name,
  type: 'ss',
  server,
  port: customer.port,
  password: customer.passwd,
  cipher: customer.method,
  udp: hasUdp(at),
  plugin: phpFirst(at('plugin'), ''),
  'plugin-opts': at('plugin_option'),
});

const shadowsocks2022: Writer = (customer, { name, server }, at) => {
  const method = phpFirst(at('method'), '2022-blake3-aes-128-gcm');
  if (typeof method !== 'string') throw new TypeError('the method in the settings of the node is not a text');
  const key = shadowsocks2022Key(customer.passwd, method);
  if (key === undefined) return undefined;
  const serverKey = phpFirst(at('server_key'), '');
  return {
    name,
    type: 'ss',
    server,
    port: portOf(at),
    password: serverKey === '' ? key : `${textOf(serverKey)}:${key}`,
    cipher: method,
    udp: hasUdp(at),
    'udp-over-tcp': phpBool(at('uot')),
  };
};

const tuic: Writer = (customer, { name, server }, at) => ({
  name,
  type: 'tuic',
  server,
  port: portOf(at),
  password: customer.passwd,
  uuid: customer.uuid,
  sni: phpFirst(at('host'), ''),
  'congestion-controller': phpFirst(at('congestion_control'), 'bbr'),
  'reduce-rtt': true,
});

const vmess: Writer = (customer, { name, server }, at) => ({
  name,
  type: 'vmess',
  server,
  port: portOf(at),
  uuid: customer.uuid,
  alterId: 0,
  cipher: phpFirst(at('encryption'), 'auto'),
  udp: hasUdp(at),
  tls: at('security') === 'tls',
  'skip-cert-verify': phpBool(at('allow_insecure')),
  servername: headerHost(at),
  network: networkOf(phpFirst(at('network'), '')),
  'ws-opts': options(at, 'ws'),
  'h2-opts': options(at, 'h2'),
  'http-opts': options(at, 'http'),
  'grpc-opts': options(at, 'grpc'),
});

/** The part for REALITY, or undefined when the app would have no key: it could not connect, so it gets no such node. */
function realityOf(at: Read): Proxy | undefined {
  const key = realityPublicKey(textOf(at('reality-opts', 'private_key'))) ?? textOf(at('reality-opts', 'public_key'));
  if (key === '') return undefined;
  return { 'public-key': key, 'short-id': phpText(at('reality-opts', 'short_ids', 0)) };
}

const vless: Writer = (customer, { name, server, settings }, given) => {
  const at: Read = isPhpArray(settings) ? given : () => null;
  const security = at('security');
  const network = networkOf(phpFirst(at('network'), 'tcp'));
  const isReality = security === 'reality';
  const reality = isReality ? realityOf(at) : undefined;
  if (isReality && !reality) return undefined;
  // Vision works on plain TCP only
  const flow = network === 'tcp' ? textOf(at('flow')) : '';
  const host = headerHost(at);
  return {
    name,
    type: 'vless',
    server,
    port: portOf(at),
    uuid: customer.uuid,
    udp: hasUdp(at),
    tls: isReality || security === 'tls' || security === 'xtls',
    'skip-cert-verify': phpBool(at('allow_insecure')),
    servername: reality ? phpFirst(at('reality-opts', 'server_names', 0), host) : host,
    network,
    'client-fingerprint': phpFirst(at('fingerprint'), 'chrome'),
    'ws-opts': options(at, 'ws'),
    'h2-opts': options(at, 'h2'),
    'grpc-opts': options(at, 'grpc'),
    ...(reality && { 'reality-opts': reality }),
    ...(flow !== '' && { flow }),
  };
};

const trojan: Writer = (customer, { name, server }, at) => ({
  name,
  type: 'trojan',
  server,
  sni: phpFirst(at('host'), ''),
  port: portOf(at),
  password: customer.uuid,
  network: networkOf(phpFirst(at('header', 'type'), at('network'), 'tcp')),
  udp: hasUdp(at),
  'skip-cert-verify': phpBool(at('allow_insecure')),
  'ws-opts': options(at, 'ws'),
  'grpc-opts': options(at, 'grpc'),
});

/** In seconds. Clash changes the port no more often than this. */
const shortestHop = 5;

const hysteria2: Writer = (customer, { name, server }, at) => {
  const [up, down] = [at('Hy2Opts', 'up_mbps'), at('Hy2Opts', 'down_mbps')];
  const [obfs, password] = [at('Hy2Opts', 'obfs'), at('Hy2Opts', 'obfs_password')].map((value) => phpFirst(value, ''));
  const isHidden = obfs !== undefined && obfs !== '' && password !== undefined && password !== '';
  const ports = textOf(at('Hy2Opts', 'hop_ports')).replaceAll(' ', '');
  const interval = phpInt(phpFirst(at('Hy2Opts', 'hop_interval'), 30));
  return {
    name,
    type: 'hysteria2',
    server,
    port: portOf(at),
    password: customer.passwd,
    sni: phpFirst(at('host'), ''),
    'skip-cert-verify': false,
    ...(phpIsPositive(up) && { up: phpInt(up) }),
    ...(phpIsPositive(down) && { down: phpInt(down) }),
    ...(isHidden && { obfs, 'obfs-password': password }),
    // the app would choose sizes of its own, which can be larger than what the way there lets through
    ...(isHidden &&
      obfs === 'gecko' && {
        'obfs-min-packet-size': phpInt(phpFirst(at('Hy2Opts', 'obfs_min_packet_size'), 600)),
        'obfs-max-packet-size': phpInt(phpFirst(at('Hy2Opts', 'obfs_max_packet_size'), 1300)),
      }),
    ...(ports !== '' && { ports, 'hop-interval': interval > shortestHop ? interval : shortestHop }),
  };
};

/** By the number of the protocol. A node of any other kind is left out. */
const writers: ReadonlyMap<number, Writer> = new Map([
  [0, shadowsocks],
  [1, shadowsocks2022],
  [2, tuic],
  [11, vmess],
  [12, vless],
  [14, trojan],
  [15, hysteria2],
]);

/** `$array[$key]` in a place that is to become an array: what is not there yet is an empty one. */
function arrayAt(map: PhpMap, key: PhpKey): readonly PhpValue[] | PhpMap {
  const value = map.get(key) ?? null;
  if (value === null || value === false) return [];
  if (isPhpArray(value)) return Array.isArray(value) ? value : phpMapOf(value);
  throw new TypeError('the profile has something else where a list of groups or proxies has to be');
}

/** The groups of the profile with these names in each group that an index names, as often as it names it. */
function withNames({ groupConfig, groupIndexes }: Profile, names: readonly string[]): PhpMap {
  const whole = phpMapOf(groupConfig);
  const times = new Map<string, number>();
  for (const index of groupIndexes) times.set(String(index), (times.get(String(index)) ?? 0) + 1);
  if (names.length === 0 || times.size === 0) return whole;
  const groups = phpMapOf(arrayAt(whole, 'proxy-groups'));
  for (const [index, count] of times) {
    const group = phpMapOf(arrayAt(groups, index));
    const added = names.flatMap((name) => Array.from({ length: count }, () => name));
    group.set('proxies', phpAppend(arrayAt(group, 'proxies'), added));
    groups.set(index, group);
  }
  return whole.set('proxy-groups', groups);
}

/** The profile with the customer's nodes in it. The formats that are related to this one take the nodes out of it. */
export function clashConfig({ customer, nodes }: Subscription, profile: Profile): PhpMap {
  const written = nodes.flatMap((node) => {
    const proxy = writers.get(node.kind)?.(customer, node, (...path) => phpAt(node.settings, ...path));
    return proxy ? [{ name: node.name, proxy }] : [];
  });
  return phpMerge(
    profile.config,
    { proxies: written.map(({ proxy }) => proxy) },
    withNames(
      profile,
      written.map(({ name }) => name),
    ),
  );
}

/** Clash, by which mihomo and the apps around it are meant. */
export const clash: Format = {
  name: 'clash',
  contentType: 'application/yaml',
  profile: 'clash',
  write: (subscription, profile) => toPhpYaml(clashConfig(subscription, profile)),
};
