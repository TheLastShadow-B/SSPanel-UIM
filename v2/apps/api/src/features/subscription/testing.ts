import type { Unit } from '@panel/db';
import { toPhpJson } from '@panel/legacy';
import type { Feature } from '../../routing/feature.ts';
import type { Customer } from './customer.ts';
import type { Format } from './format.ts';
import { subscriptionMount } from './mount.ts';

// Only for tests: a format that says what it was given, and customers and nodes that differ in one thing.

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
