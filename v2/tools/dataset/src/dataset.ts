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
import { empty, table, type Row } from './table.ts';
import { usage } from './usage.ts';

/** How many rows the seed adds to those that are in every dataset. */
const sizes = {
  /** For recordings. */
  small: { customers: 24, nodes: 12, rules: 4 },
  /** For measuring speed: 10,000 customers. */
  large: { customers: 9901, nodes: 60, rules: 40 },
} as const;
export type Size = keyof typeof sizes;
export const isSize = (value: string): value is Size => Object.hasOwn(sizes, value);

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

/**
 * The content of a whole database, every table named. It depends on the seed and the size alone: the same bytes
 * every time and on every machine. The old panel and the new one get the same.
 */
export function makeDataset(seed: number, size: Size): Dataset {
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError('a seed is a whole number, 0 or more');
  const more = sizes[size];
  const from = (name: string): Random => new Random(seed, name);
  const people = customers(from('customers'), more.customers);
  const links = people.filter(({ id }) => id !== null && !withoutLink.has(id)).map(({ id }) => id ?? '');
  return {
    tables: [
      empty('announcement'),
      table('config', settings()),
      empty('detect_ban_log'),
      table('detect_list', rules(from('rules'), more.rules)),
      table('detect_log', brokenRules(moment)),
      empty('docs'),
      empty('email_queue'),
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
      empty('invoice'),
      table(
        'link',
        links.map((id, index) => ({ id: String(index + 1), token: secret.subToken(id), userid: id })),
      ),
      empty('login_ip'),
      table('mfa_devices', secondSteps()),
      table('node', nodes(from('nodes'), more.nodes)),
      table('online_log', online(from('online'), more.customers)),
      empty('order'),
      empty('payback'),
      empty('paylist'),
      empty('product'),
      empty('stripe_event'),
      empty('subscribe_log'),
      empty('subscription'),
      empty('syslog'),
      table('tcp_probe', probes()),
      table('tcp_probe_group', probeGroups()),
      table('tcp_probe_round', probeRounds()),
      table('tcp_probe_source', probeSource()),
      table('tcp_probe_target', probeTargets()),
      empty('ticket'),
      table('user', people),
      empty('user_coupon'),
      table(
        'user_invite_code',
        ['2', '3'].map((id, index) => ({ id: String(index + 1), code: secret.invite(id), user_id: id })),
      ),
      empty('user_money_log'),
    ],
  };
}

/** What a recording says about the dataset it was made from. */
export const checksum = (dataset: Dataset): string =>
  createHash('sha256').update(JSON.stringify(dataset)).digest('hex');
