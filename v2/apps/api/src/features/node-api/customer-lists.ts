import { deviceFinder, shadowsocks2022Key } from '@panel/core';
import { readSettings, sql, type Unit } from '@panel/db';
import { fromPhpJson, nodeListAnswer, phpDateTime, PhpMap, phpTime, toPhpJson, type PhpValue } from '@panel/legacy';
import { z } from 'zod';
import { inPieces } from '../../load/pieces.ts';
import { shared } from '../../load/shared.ts';
import type { Services } from '../../services.ts';
import type { Written } from './answer.ts';
import { whole, type NodeRow } from './node.ts';

/** There are thousands of these, so they are only checked: to make numbers of the texts took longer than all the rest. */
const customer = z.object({
  id: z.string(),
  is_admin: whole,
  class: whole,
  node_group: whole,
  is_out: whole,
  node_speedlimit: whole,
  node_iplimit: whole,
  method: z.string(),
  port: whole,
  passwd: z.string(),
  uuid: z.string(),
});
type Customer = z.infer<typeof customer>;

const online = z.object({ user_id: z.string(), ip: z.string() });

/** Everybody whom some node may serve: administrators, and the customers who are not banned and not expired. */
async function customersAt(db: Unit, now: string): Promise<Customer[]> {
  const rows = await db
    .selectFrom('user')
    .select(['id', 'is_admin', 'class', 'node_group', 'node_speedlimit', 'node_iplimit'])
    .select(['method', 'port', 'passwd', 'uuid'])
    // decimals, because the sum can have more than 64 bits
    .select(sql<number>`transfer_enable <= CAST(u AS DECIMAL(20)) + CAST(d AS DECIMAL(20))`.as('is_out'))
    .where((user) =>
      user.or([user.and([user('is_banned', '=', 0), user('class_expire', '>', now)]), user('is_admin', '=', 1)]),
    )
    .orderBy('id')
    .execute();
  const customers: Customer[] = [];
  await inPieces(rows, (row) => customers.push(customer.parse(row)));
  return customers;
}

/** And of those, whom this node may serve: administrators, and the customers of its class and its group. */
const serves = (node: NodeRow, { is_admin: isAdmin, class: level, node_group: group }: Customer): boolean =>
  isAdmin === 1 || (level >= node.node_class && (node.node_group === 0 || group === node.node_group));

/** The addresses that each customer has used since then, on any node. One is here for every node it was seen on. */
async function addressesSince(db: Unit, seconds: number): Promise<ReadonlyMap<string, readonly string[]>> {
  const rows = await db.selectFrom('online_log').select(['user_id', 'ip']).where('last_time', '>', seconds).execute();
  const addresses = new Map<string, string[]>();
  await inPieces(rows, (row) => {
    const { user_id: id, ip } = online.parse(row);
    const known = addresses.get(id);
    if (known) known.push(ip);
    else addresses.set(id, [ip]);
  });
  return addresses;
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

/** Everything about a node that decides how it hears about a customer. */
const kindOf = ({ sort, custom_config: settings }: NodeRow): string =>
  JSON.stringify(sort === shadowsocks2022 ? [sort, settings] : (fields.get(sort) ?? others));

/** Writes what this node hears about a customer, or nothing when it cannot serve anybody. */
function writerFor(node: NodeRow): (person: Customer) => string {
  const shown = fields.get(node.sort) ?? others;
  // read only when somebody gets that far: with nobody on the list, a wrong method does no harm
  let method: string | undefined;
  return (person) => {
    let { passwd } = person;
    if (node.sort === shadowsocks2022) {
      method ??= methodOf(node);
      const key = shadowsocks2022Key(passwd, method);
      if (key === undefined) return '';
      passwd = key;
    }
    const told: Record<string, PhpValue> = { id: BigInt(person.id), node_speedlimit: person.node_speedlimit };
    for (const field of shown) told[field] = field === 'passwd' ? passwd : person[field];
    return toPhpJson(told);
  };
}

/** Megabits per second for a customer who has used up the traffic, where such customers are not cut off. */
const slow = 1;

/**
 * Whom the nodes let in, as the database had it at one moment, for all nodes that asked just before. Each kind of
 * node hears something else about a customer, and each class and group is another part of them, so nothing is written
 * twice: not what a kind hears about somebody, and not the whole list for nodes that are to hear the same.
 */
export class CustomerLists {
  readonly #customers: readonly Customer[];
  readonly #lines = new Map<string, Map<Customer, string>>();
  readonly #lists = new Map<string, Promise<Written>>();

  private constructor(customers: readonly Customer[]) {
    this.#customers = customers;
  }

  /** Asks the database nothing more once the signal is aborted. */
  static async read({ database, clock, config }: Services, signal: AbortSignal): Promise<CustomerLists> {
    // it belongs to no single request, and what a server for reading does not know yet has to count too
    const db = database.unit({ newest: true });
    const now = clock.now();
    const settings = await readSettings(db, ['keep_connect', 'iplimit_ignore_ips']);
    signal.throwIfAborted();
    const keepsConnected = settings.yesOrNo('keep_connect', false);
    const deviceOf = deviceFinder(settings.list('iplimit_ignore_ips', []));
    const customers = await customersAt(db, phpDateTime(now, config.timeZone));
    signal.throwIfAborted();
    const addresses = await addressesSince(db, phpTime(now) - 90);

    /** Whether somebody uses more devices than allowed. There are never more devices than addresses. */
    const hasTooMany = ({ id, node_iplimit: most }: Customer): boolean => {
      const used = addresses.get(id) ?? [];
      if (most === 0 || used.length <= most) return false;
      return new Set(used.map(deviceOf).filter((device) => device !== undefined)).size > most;
    };
    const letIn: Customer[] = [];
    await inPieces(customers, (person) => {
      const isOut = person.is_out === 1;
      if ((isOut && !keepsConnected) || hasTooMany(person)) return;
      letIn.push(isOut ? { ...person, node_speedlimit: slow } : person);
    });
    return new CustomerLists(letIn);
  }

  for(node: NodeRow): Promise<Written> {
    const kind = kindOf(node);
    const key = JSON.stringify([kind, node.node_class, node.node_group]);
    const list = this.#lists.get(key) ?? this.#write(node, kind);
    this.#lists.set(key, list);
    return list;
  }

  async #write(node: NodeRow, kind: string): Promise<Written> {
    const lines = this.#lines.get(kind) ?? new Map<Customer, string>();
    this.#lines.set(kind, lines);
    const write = writerFor(node);
    const list: string[] = [];
    await inPieces(this.#customers, (person) => {
      if (!serves(node, person)) return;
      const line = lines.get(person) ?? write(person);
      lines.set(person, line);
      if (line !== '') list.push(line);
    });
    const { body, etag } = nodeListAnswer(list);
    // as bytes, the answers to many nodes are one piece of memory, however slowly each of them reads
    return { body: Buffer.from(body), etag };
  }
}

const readings = new WeakMap<Services, () => Promise<CustomerLists>>();

/** The lists for a node that asks now: read after it asked, together with every other node that waits. */
export function customerLists(services: Services): Promise<CustomerLists> {
  const read = readings.get(services) ?? shared((signal) => CustomerLists.read(services, signal));
  readings.set(services, read);
  return read();
}
