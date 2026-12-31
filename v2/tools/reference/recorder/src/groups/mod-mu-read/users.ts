import { moment, ownAddresses } from '@panel/dataset';
import { ask, rowsOf, type Case, type CaseFile } from '../../case.ts';
import { kinds, oddNodeIds } from '../nodes.ts';

const list = (query: string): NonNullable<Case['request']> => ask('/users', query);

/** What a list shows of the customers with their numbers; holds for a node of level 1 and group 1. */
const customers = [
  'customer-ordinary',
  'customer-banned',
  'customer-expired',
  'customer-expires-now',
  'customer-out-of-traffic',
  'customer-exactly-at-traffic',
  'customer-over-ip-limit',
  'customer-at-ip-limit',
  'customer-administrator',
  'customer-speed-limit',
  'online-90-seconds',
  'online-ipv4',
  'online-ipv6',
];

const nodes: readonly (readonly [id: number, about: string, shows?: readonly string[]])[] = [
  [21, 'Shadowsocks 2022 with aes-128-gcm', ['ss2022-aes-128-gcm']],
  [22, 'Shadowsocks 2022 with aes-256-gcm', ['ss2022-aes-256-gcm']],
  [23, 'Shadowsocks 2022 with chacha8-poly1305', ['ss2022-chacha8-poly1305']],
  [24, 'Shadowsocks 2022 with chacha12-poly1305', ['ss2022-chacha12-poly1305']],
  [25, 'Shadowsocks 2022 with chacha20-poly1305', ['ss2022-chacha20-poly1305']],
  [26, 'Shadowsocks 2022 with a method that no key can be made for', ['ss2022-no-key']],
  [27, 'Shadowsocks 2022, the method is empty', ['ss2022-no-key']],
  [28, 'Shadowsocks 2022, the method is null'],
  [29, 'Shadowsocks 2022, the method is a number'],
  [30, 'Shadowsocks 2022, the settings are a number', ['custom-config-scalar']],
  [52, 'over its bandwidth', ['node-out-of-bandwidth']],
  [53, 'exactly at its bandwidth', ['node-out-of-bandwidth']],
  [54, 'one byte of bandwidth left'],
  [55, 'level 0 and group 0', ['group-and-level-0']],
  [56, 'level 0 and group 1', ['group-and-level-others']],
  [57, 'level 1 and group 0', ['group-and-level-others']],
  [58, 'level 2 and group 1', ['group-and-level-others']],
  [59, 'level 1 and group 2', ['group-and-level-others']],
  [60, 'the highest level', ['group-and-level-others']],
  [61, 'which addresses count as a device', ['address-kinds', 'online-ipv4', 'online-ipv6']],
  [62, 'a level that nobody has', ['group-and-level-others', 'customer-administrator']],
  [63, 'large numbers'],
  [68, 'a type that nobody knows', ['type-unknown']],
  [69, 'a kind that nobody knows', ['kind-unknown']],
];

export const users: CaseFile = {
  name: 'users',
  cases: (dataset) => [
    ...[...kinds].map(([id, kind]) => ({
      name: `node-${id}`,
      about: `node ${id}, one of each kind`,
      shows: ['route-users', kind, 'keep-connect-off', 'zone-shanghai', ...customers],
      request: list(`node_id=${id}`),
    })),
    ...nodes.map(([id, about, shows = []]) => ({
      name: `node-${id}`,
      about: `node ${id}, ${about}`,
      shows: ['route-users', ...shows],
      request: list(`node_id=${id}`),
    })),
    ...rowsOf(dataset, 'node')
      .filter((node) => Number(node['id']) > 200)
      .map((node) => ({
        name: `node-${node['id'] ?? ''}`,
        about: 'a node made from the seed',
        shows: ['route-users', ...(node['type'] === '0' ? ['node-hidden'] : [])],
        request: list(`node_id=${node['id'] ?? ''}`),
      })),
    ...oddNodeIds.map(([name, query, about, show]) => ({
      name,
      about,
      shows: show === undefined ? [] : [show],
      request: list(query),
    })),

    ...[1, 2, 7].map((id) => ({
      name: `keep-connect-${id}`,
      about: `node ${id}: customers out of traffic stay, and are slowed down`,
      shows: ['keep-connect-on', 'customer-out-of-traffic', 'customer-exactly-at-traffic'],
      config: { keep_connect: true },
      request: list(`node_id=${id}`),
    })),
    {
      name: 'own-addresses',
      about: 'two addresses do not count as a device; the others in the list are no addresses, or written otherwise',
      shows: ['customer-over-ip-limit', 'customer-at-ip-limit'],
      config: { iplimit_ignore_ips: ['no address', '', ownAddresses[0], '3FFF:0009:9:0::9', '::ffff:239.1.42.1'] },
      request: list('node_id=7'),
    },
    {
      name: 'a-second-later',
      about: 'a second later one customer less is there, and one device less is online',
      shows: ['customer-expires-now', 'online-90-seconds'],
      clock: moment + 1,
      request: list('node_id=7'),
    },
    {
      name: 'a-second-earlier',
      about: 'a second earlier one customer more is there, and one device more is online',
      shows: ['customer-expires-now', 'online-90-seconds'],
      clock: moment - 1,
      request: list('node_id=7'),
    },
    {
      name: 'zone-utc',
      about: 'in another zone other customers have expired',
      shows: ['zone-utc', 'customer-expires-now'],
      zone: 'UTC',
      request: list('node_id=7'),
    },
    {
      name: 'zone-utc-a-second-later',
      about: 'and a second later one less',
      shows: ['zone-utc', 'customer-expires-now'],
      zone: 'UTC',
      clock: moment + 1,
      request: list('node_id=7'),
    },
    {
      name: 'asked-twice',
      about: 'a node asks twice in one second, and both answers are the same',
      times: 2,
      request: list('node_id=7'),
    },
    {
      name: 'asked-again',
      about: 'and once more in that second: the time of the node is there already, so nothing changes',
      follows: true,
      request: list('node_id=7'),
    },
  ],
};
