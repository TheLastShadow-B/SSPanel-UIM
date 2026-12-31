import { isPhpArray, phpBool, phpFirst, toPhpYaml, type PhpMap, type PhpValue } from '@panel/legacy';
import type { Format, Profile, Subscription } from '../format.ts';
import {
  configWith,
  hasUdp,
  headerHost,
  hysteria2Of,
  options,
  portOf,
  realityOf,
  shadowsocks2022Of,
  textOf,
  type Read,
  type Writer,
  type Writers,
} from './clash-like.ts';

/** Clash knows an upgrade of HTTP as a kind of WebSocket. */
const networkOf = (network: PhpValue): PhpValue => (network === 'httpupgrade' ? 'ws' : network);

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
  const found = shadowsocks2022Of(customer, at);
  return (
    found && {
      name,
      type: 'ss',
      server,
      port: portOf(at),
      password: found.password,
      cipher: found.method,
      udp: hasUdp(at),
      'udp-over-tcp': phpBool(at('uot')),
    }
  );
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

const vless: Writer = (customer, { name, server, settings }, given) => {
  const at: Read = isPhpArray(settings) ? given : () => null;
  const security = at('security');
  const network = networkOf(phpFirst(at('network'), 'tcp'));
  const isReality = security === 'reality';
  const reality = isReality ? realityOf(at) : undefined;
  if (isReality && !reality) return undefined;
  // Vision works on plain TCP only
  const flow = network === 'tcp' ? textOf(at('flow')) : '';
  return {
    name,
    type: 'vless',
    server,
    port: portOf(at),
    uuid: customer.uuid,
    udp: hasUdp(at),
    tls: isReality || security === 'tls' || security === 'xtls',
    'skip-cert-verify': phpBool(at('allow_insecure')),
    servername: reality ? reality.serverName : headerHost(at),
    network,
    'client-fingerprint': phpFirst(at('fingerprint'), 'chrome'),
    'ws-opts': options(at, 'ws'),
    'h2-opts': options(at, 'h2'),
    'grpc-opts': options(at, 'grpc'),
    ...(reality && { 'reality-opts': { 'public-key': reality.key, 'short-id': reality.shortId } }),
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

const hysteria2: Writer = (customer, { name, server }, at) => {
  const { up, down, hiding, sizes, hopping } = hysteria2Of(at);
  return {
    name,
    type: 'hysteria2',
    server,
    port: portOf(at),
    password: customer.passwd,
    sni: phpFirst(at('host'), ''),
    'skip-cert-verify': false,
    ...(up !== undefined && { up }),
    ...(down !== undefined && { down }),
    ...(hiding && { obfs: hiding.obfs, 'obfs-password': hiding.password }),
    ...(sizes && { 'obfs-min-packet-size': sizes.least, 'obfs-max-packet-size': sizes.most }),
    ...(hopping && { ports: hopping.ports, 'hop-interval': hopping.interval }),
  };
};

const writers: Writers = new Map([
  [0, shadowsocks],
  [1, shadowsocks2022],
  [2, tuic],
  [11, vmess],
  [12, vless],
  [14, trojan],
  [15, hysteria2],
]);

/** The profile with the customer's nodes in it. The formats that are related to this one take the nodes out of it. */
export const clashConfig = (subscription: Subscription, profile: Profile): PhpMap =>
  configWith(writers, subscription, profile);

/** Clash, by which mihomo and the apps around it are meant. */
export const clash: Format = {
  name: 'clash',
  contentType: 'application/yaml',
  profile: 'clash',
  write: (subscription, profile) => toPhpYaml(clashConfig(subscription, profile)),
};
