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
  type PhpKey,
  type PhpMap,
  type PhpValue,
} from '@panel/legacy';
import type { Customer } from '../customer.ts';
import type { Profile, SubscribedNode, Subscription } from '../format.ts';

// What Clash and Stash have in common for good: what the settings of a node mean, and how the nodes get into a
// profile. The fields that an app reads stand in the file of that app, even where both have the same today: each app
// gives them its own names, and Hysteria 2 has two already.

export type Proxy = Readonly<Record<string, PhpValue>>;
/** Reads one setting of the node. */
export type Read = (...path: readonly (string | number)[]) => PhpValue;
/** Writes a node for an app, or undefined when the app could not connect to it: then it gets no such node. */
export type Writer = (customer: Customer, node: SubscribedNode, at: Read) => Proxy | undefined;
/** By the number of the protocol. A node of any other kind is left out. */
export type Writers = ReadonlyMap<number, Writer>;

/** `(string) $value` of a setting that stands in no list, so that it is text and not a single byte. */
export function textOf(value: PhpValue): string {
  const text = phpText(value);
  if (typeof text !== 'string') throw new TypeError('a setting of the node is half of a character');
  return text;
}

/** The port that the customer connects to, which can be another one than the node listens on. */
export const portOf = (at: Read): PhpValue => phpInt(phpFirst(at('offset_port_user'), at('offset_port_node'), 443));
export const hasUdp = (at: Read): boolean => phpBool(phpFirst(at('udp'), true));
/** The first name in the header, or else the one of the node. */
export const headerHost = (at: Read): PhpValue =>
  phpFirst(at('header', 'request', 'headers', 'Host', 0), at('host'), '');
/** Both ways of writing the name of a group of settings. */
export const options = (at: Read, kind: string): PhpValue => phpFirst(at(`${kind}-opts`), at(`${kind}_opts`));

/** The method and the password for Shadowsocks 2022, or undefined when the method is none of this kind. */
export function shadowsocks2022Of(customer: Customer, at: Read) {
  const method = phpFirst(at('method'), '2022-blake3-aes-128-gcm');
  if (typeof method !== 'string') throw new TypeError('the method in the settings of the node is not a text');
  const key = shadowsocks2022Key(customer.passwd, method);
  if (key === undefined) return undefined;
  const serverKey = phpFirst(at('server_key'), '');
  return { method, password: serverKey === '' ? key : `${textOf(serverKey)}:${key}` };
}

/** What the app has to know for REALITY, or undefined when it would have no key. */
export function realityOf(at: Read) {
  const key = realityPublicKey(textOf(at('reality-opts', 'private_key'))) ?? textOf(at('reality-opts', 'public_key'));
  if (key === '') return undefined;
  return {
    key,
    shortId: phpText(at('reality-opts', 'short_ids', 0)),
    serverName: phpFirst(at('reality-opts', 'server_names', 0), headerHost(at)),
  };
}

/** In seconds. The apps change the port no more often than this. */
const shortestHop = 5;

/** What a node with Hysteria 2 says about its speeds, how it hides and the ports it changes between, if it does. */
export function hysteria2Of(at: Read) {
  const own = (name: string): PhpValue => at('Hy2Opts', name);
  const speed = (name: string) => (phpIsPositive(own(name)) ? phpInt(own(name)) : undefined);
  const obfs = phpFirst(own('obfs'), '');
  const password = phpFirst(own('obfs_password'), '');
  const ports = textOf(own('hop_ports')).replaceAll(' ', '');
  const interval = phpInt(phpFirst(own('hop_interval'), 30));
  return {
    up: speed('up_mbps'),
    down: speed('down_mbps'),
    hiding: obfs === '' || password === '' ? undefined : { obfs, password },
    // the app would choose sizes of its own, which can be larger than what the way there lets through
    sizes:
      obfs === 'gecko' && password !== ''
        ? {
            least: phpInt(phpFirst(own('obfs_min_packet_size'), 600)),
            most: phpInt(phpFirst(own('obfs_max_packet_size'), 1300)),
          }
        : undefined,
    hopping: ports === '' ? undefined : { ports, interval: interval > shortestHop ? interval : shortestHop },
  };
}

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

/** The profile with the customer's nodes in it, each as its writer writes it. */
export function configWith(writers: Writers, { customer, nodes }: Subscription, profile: Profile): PhpMap {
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
