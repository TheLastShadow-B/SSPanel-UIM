import { createHash } from 'node:crypto';
import type { Dataset } from '@panel/db/tools';
import { secret } from './canaries.ts';
import { customers } from './customers.ts';
import { localTime, moment } from './moment.ts';
import { nodes } from './nodes.ts';
import { online } from './online.ts';
import { probeGroups, probeRounds, probes, probeSource, probeTargets } from './probes.ts';
import { Random } from './random.ts';
import { brokenRules, rules } from './rules.ts';
import { settings } from './settings.ts';
import { subscriptionTables } from './subscriptions/index.ts';
import { empty, table, type Row, type TableName } from './table.ts';
import { usage } from './usage.ts';

/** How many rows come to those that are in all of these: targets that are always the same, and the rest from the seed. */
const sizes = {
  /** For recordings. */
  small: { customers: 24, nodes: 12, rules: 4, targets: 0 },
  /** For measuring speed: 10,000 customers. */
  large: { customers: 9901, nodes: 60, rules: 40, targets: 0 },
  /** What is in both, and so many targets that a node may send a longer report. */
  targets: { customers: 0, nodes: 0, rules: 0, targets: 14 },
} as const;
/** `sub` holds other data than these: what the recordings of the subscriptions need, and nothing else. */
export type Size = keyof typeof sizes | 'sub';
export const isSize = (value: string): value is Size => value === 'sub' || Object.hasOwn(sizes, value);

/** Customers without a link to their subscription: they get one when they first ask for it. */
const withoutLink = new Set(['35']);

const secondSteps = (): readonly Row<'mfa_devices'>[] =>
  [1, 2].map((customer) => ({
    id: String(customer),
    userid: String(customer),
    body: JSON.stringify({ token: secret.totp(customer) }),
    name: '手机 "app"',
    rawid: null,
    created_at: localTime(moment - 86_400),
    used_at: null,
    type: 'totp',
  }));

/** Every table of the database, in the order in which a dataset has them. */
const tables: readonly TableName[] = [
  'announcement',
  'config',
  'detect_ban_log',
  'detect_list',
  'detect_log',
  'docs',
  'email_queue',
  'gift_card',
  'hourly_usage',
  'invoice',
  'link',
  'login_ip',
  'mfa_devices',
  'node',
  'online_log',
  'order',
  'payback',
  'paylist',
  'product',
  'stripe_event',
  'subscribe_log',
  'subscription',
  'syslog',
  'tcp_probe',
  'tcp_probe_group',
  'tcp_probe_round',
  'tcp_probe_source',
  'tcp_probe_target',
  'ticket',
  'user',
  'user_coupon',
  'user_invite_code',
  'user_money_log',
];

/** With every table named, so that what is in none of these is emptied. */
function whole(filled: Dataset['tables']): Dataset {
  const others = tables.filter((name) => !filled.some(({ table }) => table === name)).map(empty);
  const place = ({ table }: { readonly table: string }): number => tables.findIndex((name) => name === table);
  return { tables: [...filled, ...others].sort((a, b) => place(a) - place(b)) };
}

/**
 * The content of a whole database, every table named. It depends on the seed and the size alone: the same bytes
 * every time and on every machine. The old panel and the new one get the same.
 */
export function makeDataset(seed: number, size: Size): Dataset {
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError('a seed is a whole number, 0 or more');
  if (size === 'sub') return whole(subscriptionTables(seed));
  const more = sizes[size];
  const from = (name: string): Random => new Random(seed, name);
  const people = customers(from('customers'), more.customers, from('administrators'));
  const links = people.filter(({ id }) => id !== null && !withoutLink.has(id)).map(({ id }) => id ?? '');
  return whole([
    table('config', settings()),
    table('detect_list', rules(from('rules'), more.rules)),
    table('detect_log', brokenRules(moment)),
    table('gift_card', [
      {
        id: '1',
        card: secret.giftCard(1),
        balance: '50',
        create_time: String(moment - 86_400),
        status: '0',
        use_time: '0',
        use_user: '0',
      },
    ]),
    table('hourly_usage', usage()),
    table(
      'link',
      links.map((id, index) => ({ id: String(index + 1), token: secret.subToken(id), userid: id })),
    ),
    table('mfa_devices', secondSteps()),
    table('node', nodes(from('nodes'), more.nodes, from('addresses of nodes'))),
    table('online_log', online(from('online'), more.customers)),
    table('tcp_probe', probes()),
    table('tcp_probe_group', probeGroups(more.targets)),
    table('tcp_probe_round', probeRounds()),
    table('tcp_probe_source', probeSource()),
    table('tcp_probe_target', probeTargets(more.targets)),
    table('user', people),
    table(
      'user_invite_code',
      ['2', '3'].map((id, index) => ({ id: String(index + 1), code: secret.invite(id), user_id: id })),
    ),
  ]);
}

/** What a recording says about the dataset it was made from. */
export const checksum = (dataset: Dataset): string =>
  createHash('sha256').update(JSON.stringify(dataset)).digest('hex');
