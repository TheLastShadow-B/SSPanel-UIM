import { deviceFinder, shadowsocks2022Key } from '@panel/core';
import { readSettings, type Unit } from '@panel/db';
import { fromPhpJson, phpDateTime, PhpMap, phpTime, type PhpValue } from '@panel/legacy';
import { z } from 'zod';
import { dataWithEtag, refused } from './answer.ts';
import type { NodeCall } from './mount.ts';
import { forNode, int64, whole, type NodeRow } from './node.ts';

const customer = z.object({
  id: int64,
  u: int64,
  d: int64,
  transfer_enable: int64,
  node_speedlimit: whole,
  node_iplimit: whole,
  method: z.string(),
  port: whole,
  passwd: z.string(),
  uuid: z.string(),
});
type Customer = z.infer<typeof customer>;

const online = z.object({ user_id: z.string(), ip: z.string() });

/** Everybody whom this node may serve: administrators, and the customers of its class and group who are not expired. */
async function customersOf(db: Unit, node: NodeRow, now: string): Promise<Customer[]> {
  const rows = await db
    .selectFrom('user')
    .select(['id', 'u', 'd', 'transfer_enable', 'node_speedlimit', 'node_iplimit', 'method', 'port', 'passwd', 'uuid'])
    .where((user) =>
      user.or([
        user.and([
          user('is_banned', '=', 0),
          user('class_expire', '>', now),
          user('class', '>=', node.node_class),
          ...(node.node_group === 0 ? [] : [user('node_group', '=', node.node_group)]),
        ]),
        user('is_admin', '=', 1),
      ]),
    )
    .orderBy('id')
    .execute();
  return rows.map((row) => customer.parse(row));
}

/** How many devices each customer has used since then, on any node. */
async function devicesSince(
  db: Unit,
  seconds: number,
  ignored: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const deviceOf = deviceFinder(ignored);
  const devices = new Map<string, Set<string>>();
  for (const row of await db
    .selectFrom('online_log')
    .select(['user_id', 'ip'])
    .where('last_time', '>', seconds)
    .execute()) {
    const { user_id: id, ip } = online.parse(row);
    const device = deviceOf(ip);
    if (device === undefined) continue;
    const seen = devices.get(id);
    if (seen) seen.add(device);
    else devices.set(id, new Set([device]));
  }
  return new Map([...devices].map(([id, seen]) => [id, seen.size]));
}

const shadowsocks2022 = 1;

/** The method that the settings of a node with Shadowsocks 2022 name. */
function methodOf(node: NodeRow): string {
  const settings = fromPhpJson(node.custom_config, { objects: true });
  const method = (settings instanceof PhpMap ? settings.get('method') : null) ?? '2022-blake3-aes-128-gcm';
  if (typeof method !== 'string') throw new TypeError('the method in the settings of the node is not a text');
  return method;
}

type Field = 'method' | 'port' | 'passwd' | 'uuid';

/** What nodes of each kind hear about a customer besides the id and the speed limit. A kind that is not here hears all of `others`. */
const fields: ReadonlyMap<number, readonly Field[]> = new Map([
  [1, ['passwd']],
  [2, ['passwd', 'uuid']],
  [11, ['uuid']],
  [12, ['uuid']],
  [14, ['uuid']],
  [15, ['passwd']],
]);
const others: readonly Field[] = ['method', 'port', 'passwd'];

/** Megabits per second for a customer who has used up the traffic, where such customers are not cut off. */
const slow = 1;

/** GET /mod_mu/users: whom the node lets in. That it asks is also the sign that it is alive. */
export const customers = ({ query, request, db, services: { clock, config } }: NodeCall) =>
  forNode(db, query.get('node_id'), async (node) => {
    const now = clock.now();
    const seconds = phpTime(now);
    await db.updateTable('node').set({ node_heartbeat: seconds }).where('id', '=', node.id).execute();
    if (node.node_bandwidth_limit !== 0n && node.node_bandwidth_limit <= node.node_bandwidth) {
      return refused('Node out of bandwidth.');
    }

    const settings = await readSettings(db, ['keep_connect', 'iplimit_ignore_ips']);
    const keepsConnected = settings.yesOrNo('keep_connect', false);
    const found = await customersOf(db, node, phpDateTime(now, config.timeZone));
    const devices = await devicesSince(db, seconds - 90, settings.list('iplimit_ignore_ips', []));

    const shown = fields.get(node.sort) ?? others;
    const list: Record<string, PhpValue>[] = [];
    // read only when somebody gets that far: with nobody on the list, a wrong method does no harm
    let method: string | undefined;
    for (const person of found) {
      const isOut = person.transfer_enable <= person.u + person.d;
      if (isOut && !keepsConnected) continue;
      if (person.node_iplimit !== 0 && person.node_iplimit < (devices.get(String(person.id)) ?? 0)) continue;

      let { passwd } = person;
      if (node.sort === shadowsocks2022) {
        method ??= methodOf(node);
        const key = shadowsocks2022Key(passwd, method);
        if (key === undefined) continue;
        passwd = key;
      }
      const told: Record<string, PhpValue> = {
        id: person.id,
        node_speedlimit: isOut ? slow : person.node_speedlimit,
      };
      for (const field of shown) told[field] = field === 'passwd' ? passwd : person[field];
      list.push(told);
    }
    return dataWithEtag(request, list);
  });
