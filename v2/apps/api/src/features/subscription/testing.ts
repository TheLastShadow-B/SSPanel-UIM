import { readFileSync } from 'node:fs';
import type { Unit } from '@panel/db';
import { toPhpJson } from '@panel/legacy';
import type { Feature } from '../../routing/feature.ts';
import type { Customer } from './customer.ts';
import type { Format } from './format.ts';
import { subscriptionMount } from './mount.ts';

// Only for tests: a format that says what it was given, customers and nodes that differ in one thing, and what the old
// panel answered.

export const plainFormat: Format = {
  name: 'plain',
  contentType: 'text/x-plain',
  write: ({ nodes, link }) => `${link}\n${nodes.map(({ name, server }) => `${name} ${server}\n`).join('')}`,
};
const withProfile: Format = {
  name: 'with-profile',
  contentType: 'text/x-profile',
  profile: 'clash',
  write: (_, { config, groupIndexes, groupConfig }) => toPhpJson([config, groupIndexes, groupConfig]),
};
export const plainSubscription: Feature = {
  name: 'subscription',
  raw: [subscriptionMount([plainFormat, withProfile])],
};

export const customer = (more: Partial<Customer> = {}): Customer => ({
  id: 7n,
  u: 1n,
  d: 2n,
  transfer_enable: 3n,
  class: 1,
  class_expire: '2026-06-30 23:59:59',
  node_group: 0,
  entry_group: 0,
  is_admin: 0,
  is_banned: 0,
  port: 10_007,
  passwd: 'passwd-7',
  uuid: '00000000-0000-4000-8000-000000000007',
  method: 'aes-128-gcm',
  token: 'token-7',
  ...more,
});

/** Gives a setting its value. Those of the old panel have no row in a database that is new. */
export async function setSetting(db: Unit, item: string, value: string): Promise<void> {
  await db.deleteFrom('config').where('item', '=', item).execute();
  await db.insertInto('config').values({ item, value }).execute();
}

/** Puts a customer into the database, with the token `token-<id>`. */
export async function addCustomer(
  db: Unit,
  id: number,
  more: Partial<Record<string, string | number | bigint>> = {},
): Promise<void> {
  await db
    .insertInto('user')
    .values({
      id: BigInt(id),
      user_name: `Customer ${id}`,
      email: `${id}@example.com`,
      pass: `pass-${id}`,
      passwd: `passwd-${id}`,
      uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
      api_token: `api-token-${id}`,
      method: 'aes-128-gcm',
      port: 10_000 + id,
      class: 1,
      class_expire: '2026-06-30 23:59:59',
      reg_date: '2025-06-15 12:00:00',
      u: 1n,
      d: 2n,
      transfer_enable: 9_007_199_254_740_993n,
      ...more,
    })
    .execute();
  await db
    .insertInto('link')
    .values({ token: `token-${id}`, userid: BigInt(id) })
    .execute();
}

export async function addNode(
  db: Unit,
  name: string,
  more: Partial<Record<string, string | number | bigint>> = {},
): Promise<void> {
  await db
    .insertInto('node')
    .values({ name, server: 'node.example.com', password: name, sort: 0, custom_config: '{}', ...more })
    .execute();
}

interface Recorded {
  /** The number of the customer who asked. */
  readonly customer: number;
  /** In the order of their names, which are in small letters. */
  readonly headers: readonly (readonly [name: string, value: string])[];
  readonly body: string;
}

/**
 * The answer of the old panel in one of v2/recordings, such as `sub-surge/surge/one-node`. This is for a few of them in
 * a fast test; `panel check recordings` is what sends all of them.
 */
export function recorded(name: string): Recorded {
  const [group = '', file = '', which = ''] = name.split('/');
  const all = readFileSync(new URL(`../../../../../recordings/${group}/${file}.txt`, import.meta.url), 'utf8');
  const [, after = ''] = all.split(`\n=== ${file}/${which}\n`);
  const [asked = '', answer] = (after.split('\n=== ')[0] ?? '').split('\nanswer 200\n');
  const customer = /^request GET \/sub\/canary-sub-token-(\d+)\//m.exec(asked)?.[1];
  if (customer === undefined || answer === undefined) throw new Error(`${name} is no recording of a subscription`);
  // a line with bytes that cannot be seen is written in another way
  if (/^[%>] /m.test(answer)) throw new Error(`${name} has lines that only the replay can read`);
  return {
    customer: Number(customer),
    headers: [...answer.matchAll(/^header (\S+): (.*)$/gm)].map(([, key = '', value = '']) => [
      key.toLowerCase(),
      value,
    ]),
    body: [...answer.matchAll(/^\|(?: (.*))?$/gm)].map(([, text = '']) => `${text}\n`).join(''),
  };
}
