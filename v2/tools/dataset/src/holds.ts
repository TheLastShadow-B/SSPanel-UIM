import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Dataset } from '@panel/db/tools';
import { canaries, type Canary } from './canaries.ts';
import { firstSeeded as firstSeededCustomer } from './customers.ts';
import type { Size } from './dataset.ts';
import { localTime, moment } from './moment.ts';
import { firstSeeded as firstSeededNode } from './nodes.ts';
import type { TableName } from './table.ts';

type Row = Readonly<Record<string, string | null>>;
type Rows = (table: TableName) => readonly Row[];

const rowsOf =
  ({ tables }: Dataset): Rows =>
  (name) => {
    const found = tables.find(({ table }) => table === name);
    return (found?.rows ?? []).map((row) =>
      Object.fromEntries((found?.columns ?? []).map((column, index) => [column, row[index] ?? null])),
    );
  };

/** Text of a column as a number that is exact. */
const n = (value: string | null | undefined): bigint => BigInt(value ?? '0');
const used = ({ u, d }: Row): bigint => n(u) + n(d);
const allowed = ({ transfer_enable }: Row): bigint => n(transfer_enable);
const custom = (rows: Rows, pattern: RegExp): number =>
  rows('node').filter(({ custom_config }) => pattern.test(custom_config ?? '')).length;
const kind = (rows: Rows, sort: string): number => rows('node').filter((node) => node['sort'] === sort).length;
const named = (rows: Rows, pattern: RegExp): number =>
  [...rows('node').map(({ name }) => name), ...rows('user').map(({ user_name }) => user_name)].filter((name) =>
    pattern.test(name ?? ''),
  ).length;
const devices = (rows: Rows): ReadonlyMap<string, number> => {
  const seen = new Map<string, number>();
  for (const { user_id, last_time } of rows('online_log')) {
    if (n(last_time) > BigInt(moment - 90)) seen.set(user_id ?? '', (seen.get(user_id ?? '') ?? 0) + 1);
  }
  return seen;
};
const limited = (rows: Rows, test: (seen: number, limit: number) => boolean): number => {
  const seen = devices(rows);
  return rows('user').filter(
    ({ id, node_iplimit }) => node_iplimit !== '0' && test(seen.get(id ?? '') ?? 0, Number(node_iplimit)),
  ).length;
};
const now = localTime(moment);
const names = ['user', 'link', 'mfa_devices', 'user_invite_code', 'gift_card', 'node', 'config'] as const;

type Wanted = readonly (readonly [what: string, count: (rows: Rows) => number])[];

/** The settings of the reference panel are a file, not a table. */
const referenceSettings = readFileSync(resolve(import.meta.dirname, '../../reference/config.php'), 'utf8');
/** How often this file gives a setting exactly this text. */
const inSettings = (setting: string, text: string): number =>
  referenceSettings.split('\n').filter((line) => line === `$_ENV['${setting}'] = '${text}';`).length;

const secrets = (which: (canary: Canary) => boolean): Wanted =>
  canaries.filter(which).map(({ kind: what, where, text }) => {
    const [table, column = ''] = where.split('.');
    const [, setting] = /^config\.php (\w+)$/.exec(where) ?? [];
    const count = (rows: Rows): number =>
      setting === undefined
        ? names
            .filter((name) => name === table)
            .flatMap(rows)
            .filter((row) => row[column]?.includes(text)).length
        : inSettings(setting, text);
    return [`canaries: ${what}`, count] as const;
  });

/** What every dataset must hold, whatever its seed and its size, each with a way to count it. */
const everywhere: Wanted = [
  ...['0', '1', '2', '3', '11', '12', '14', '15'].map(
    (sort) => [`nodes of the kind ${sort}`, (rows: Rows) => kind(rows, sort)] as const,
  ),
  ['nodes with REALITY and its options', (rows) => custom(rows, /"security":"reality".*"reality-opts":\{"/)],
  ['nodes with REALITY without its options', (rows) => custom(rows, /^(?!.*reality-opts).*"security":"reality"/)],
  ['node settings that are empty', (rows) => custom(rows, /^(\{\}|\[\]|null)$/)],
  ['node settings that PHP cannot read', (rows) => custom(rows, /:\d+\.[,}]/)],
  ['node settings that are one value', (rows) => custom(rows, /^(\d+|".*"|true)$/)],
  ['node settings inside each other', (rows) => custom(rows, /\{"\w+":\{"\w+":\{/)],
  ['node settings with an empty list and an empty map', (rows) => custom(rows, /\{\}.*\[\]/)],
  ['node settings with whole numbers written as fractions', (rows) => custom(rows, /:\d+\.0+[,}]/)],
  ['hidden nodes', (rows) => rows('node').filter(({ type }) => type === '0').length],
  [
    'nodes over their bandwidth',
    (rows) =>
      rows('node').filter(
        ({ node_bandwidth_limit: limit, node_bandwidth: node }) => limit !== '0' && n(limit) < n(node),
      ).length,
  ],
  ['nodes of no known kind', (rows) => kind(rows, '99')],
  ['nodes of group 0', (rows) => rows('node').filter(({ node_group }) => node_group === '0').length],
  ['nodes of another group', (rows) => rows('node').filter(({ node_group }) => node_group !== '0').length],
  ['nodes of level 0', (rows) => rows('node').filter(({ node_class }) => node_class === '0').length],
  ['nodes of a higher level', (rows) => rows('node').filter(({ node_class }) => node_class !== '0').length],
  ['customers with an entry group', (rows) => rows('user').filter(({ entry_group }) => entry_group !== '0').length],
  ['banned customers', (rows) => rows('user').filter(({ is_banned }) => is_banned === '1').length],
  ['expired customers', (rows) => rows('user').filter(({ class_expire }) => (class_expire ?? '') < now).length],
  [
    'customers who expire this very second',
    (rows) => rows('user').filter(({ class_expire }) => class_expire === now).length,
  ],
  ['customers out of traffic', (rows) => rows('user').filter((user) => used(user) > allowed(user)).length],
  [
    'customers exactly at their traffic',
    (rows) => rows('user').filter((user) => used(user) > 0n && used(user) === allowed(user)).length,
  ],
  ['administrators', (rows) => rows('user').filter(({ is_admin }) => is_admin === '1').length],
  ...['aes-128-gcm', 'aes-256-gcm', 'chacha8-poly1305', 'chacha12-poly1305', 'chacha20-poly1305'].map(
    (method) =>
      [`nodes with 2022-blake3-${method}`, (rows: Rows) => custom(rows, new RegExp(`2022-blake3-${method}`))] as const,
  ),
  [
    'Shadowsocks 2022 nodes for which no key can be made',
    (rows) =>
      rows('node').filter(({ sort, custom_config }) => sort === '1' && /"method":"(?!2022)/.test(custom_config ?? ''))
        .length,
  ],
  ['names outside ASCII', (rows) => named(rows, /\P{ASCII}/u)],
  ['names that look like a number', (rows) => named(rows, /^-?\d[\dx.e]*F?$/)],
  ['names that look like yes, no or nothing', (rows) => named(rows, /^(true|false|no|null|~)$/i)],
  ['names that look like a date', (rows) => named(rows, /^\d{4}-\d\d-\d\d$/)],
  ['names of 200 characters and more', (rows) => named(rows, /^.{200,}$/)],
  ['the largest number of PHP', (rows) => rows('user').filter(({ u }) => u === '9223372036854775807').length],
  ...secrets(({ where }) => /^(user\.(passwd|uuid)|link|node|config)/.test(where)),
];

/** What the nodes ask for and report, and what else the panel keeps. */
const small: Wanted = [
  ['nodes of no known type', (rows) => rows('node').filter(({ type }) => !['0', '1'].includes(type ?? '')).length],
  [
    'hidden nodes with an address of their own',
    (rows) => rows('node').filter(({ type, ipv4 }) => type === '0' && ipv4 !== '127.0.0.1').length,
  ],
  ['node settings with a slash, quotes and Chinese', (rows) => custom(rows, /(?=.*\/)(?=.*\\")(?=.*[\u4e00-\u9fff])/)],
  ...['0', '1'].map(
    (type) =>
      [
        `nodes whose rate moves, type ${type}`,
        (rows: Rows) =>
          rows('node').filter((node) => node['is_dynamic_rate'] === '1' && node['dynamic_rate_type'] === type).length,
      ] as const,
  ),
  [
    'nodes with decimals in the rate',
    (rows) => rows('node').filter((node) => !node['traffic_rate']?.endsWith('.00')).length,
  ],
  ['ordinary customers', (rows) => rows('user').filter(({ remark }) => remark === 'ordinary').length],
  ['customers with more addresses than allowed', (rows) => limited(rows, (seen, limit) => seen > limit)],
  ['customers with as many addresses as allowed', (rows) => limited(rows, (seen, limit) => seen === limit)],
  ['customers with a speed limit', (rows) => rows('user').filter((user) => user['node_speedlimit'] !== '0').length],
  ['devices seen less than 90 seconds ago', (rows) => [...devices(rows).values()].reduce((sum, seen) => sum + seen, 0)],
  [
    'devices seen 90 seconds ago or earlier',
    (rows) => rows('online_log').filter(({ last_time }) => n(last_time) <= BigInt(moment - 90)).length,
  ],
  ['devices with IPv4', (rows) => rows('online_log').filter(({ ip }) => ip?.startsWith('::ffff:')).length],
  ['devices with IPv6', (rows) => rows('online_log').filter(({ ip }) => !ip?.startsWith('::ffff:')).length],
  ['probe groups', (rows) => rows('tcp_probe_group').length],
  ['probe sources', (rows) => rows('tcp_probe_source').length],
  ['detect rules', (rows) => rows('detect_list').length],
  ['amounts of money below nothing', (rows) => rows('user').filter(({ money }) => money?.startsWith('-')).length],
  ['columns that hold nothing', (rows) => rows('user').filter((user) => user['last_login_time'] === null).length],
  ...secrets(({ where }) => !/^(user\.(passwd|uuid)|link|node|config)/.test(where)),
];

const seededNodes = (rows: Rows, test: (hidden: boolean, addressed: boolean) => boolean): number =>
  rows('node').filter(
    ({ id, type, ipv4, ipv6 }) =>
      n(id) >= firstSeededNode && test(type === '0', ipv4 !== '127.0.0.1' || ipv6 !== '::1'),
  ).length;

/** What another seed must bring, so that it tests more than the rows that are written by hand. */
const fromSeed: Wanted = [
  ['nodes from the seed that are hidden', (rows) => seededNodes(rows, (hidden) => hidden)],
  ['nodes from the seed that are not hidden', (rows) => seededNodes(rows, (hidden) => !hidden)],
  [
    'hidden nodes from the seed with an address of their own',
    (rows) => seededNodes(rows, (hidden, own) => hidden && own),
  ],
  [
    'other nodes from the seed with an address of their own',
    (rows) => seededNodes(rows, (hidden, own) => !hidden && own),
  ],
  ['nodes from the seed without an address of their own', (rows) => seededNodes(rows, (_, own) => !own)],
  [
    'administrators from the seed',
    (rows) => rows('user').filter(({ id, is_admin }) => n(id) >= firstSeededCustomer && is_admin === '1').length,
  ],
];

/** What makes a report of a node longer. */
const manyTargets: Wanted = [['more than 31 targets', (rows) => Math.max(0, rows('tcp_probe_target').length - 31)]];

/** What only the apps of customers get to see. */
const subscriptions: Wanted = [
  ['REALITY private keys with - and _', (rows) => custom(rows, /"private_key":"(?=[^"]*-)(?=[^"]*_)[^"]{43}"/)],
  ['REALITY private keys with + and /', (rows) => custom(rows, /"private_key":"(?=[^"]*\+)(?=[^"]*\/)[^"]{43}"/)],
  ['REALITY private keys with = at the end', (rows) => custom(rows, /"private_key":"(?=[^"]*\+)[^"]{43}="/)],
  [
    'nodes with a name that another one has',
    (rows) => rows('node').length - new Set(rows('node').map(({ name }) => name)).size,
  ],
  [
    'links whose customer is gone',
    (rows) => rows('link').filter(({ userid }) => !rows('user').some(({ id }) => id === userid)).length,
  ],
  ['the largest number of the database', (rows) => rows('user').filter(({ u }) => u === '18446744073709551615').length],
];

export interface Held {
  readonly what: string;
  readonly count: number;
}

export function holds(dataset: Dataset, size: Size): readonly Held[] {
  const rows = rowsOf(dataset);
  const seeded = [...small, ...fromSeed];
  const more = { small: seeded, large: seeded, targets: [...small, ...manyTargets], sub: subscriptions }[size];
  return [...everywhere, ...more].map(([what, count]) => ({
    what,
    count: count(rows),
  }));
}
