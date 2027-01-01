import { rateAt } from '@panel/core';
import { localTime } from '@panel/dataset';
import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import { people } from './customers.ts';
import type { Session } from './data.ts';
import { environment } from './environment.ts';
import { fetchThrough, type Fetched, type Order } from './fetch.ts';
import { allExchanges } from './front.ts';
import { nodes, type TestNode } from './nodes.ts';
import { period } from './programs.ts';
import { untilAllAsked } from './waiting.ts';
import { customerCalled, type Way } from './ways.ts';

interface Bytes {
  readonly up: number;
  readonly down: number;
}
const none: Bytes = { up: 0, down: 0 };
const plus = (a: Bytes, b: Bytes): Bytes => ({ up: a.up + b.up, down: a.down + b.down });
export const total = ({ up, down }: Bytes): number => up + down;
const keyOf = (customer: number, node: number): string => `${customer} on ${node}`;

const fetched = new Map<string, Bytes>();
let orders = 0;

/** Fetches through a node and keeps in mind how much it was. No two orders are for the same number of bytes. */
export async function use({ customer, node, door }: Way, order: Order): Promise<Fetched> {
  orders += 1;
  const result = await fetchThrough(door, { ...order, up: order.up + orders * 7, down: order.down + orders * 13 });
  const isThere = result.ok && [environment.nodeAddress, environment.nodeAddressV6].includes(result.from);
  const key = keyOf(customer, node.id);
  if (isThere) fetched.set(key, plus(fetched.get(key) ?? none, result));
  return { ...result, ok: isThere };
}

const report = z.object({ data: z.array(z.object({ user_id: z.number(), u: z.number(), d: z.number() })) });

interface Reported extends Bytes {
  readonly customer: number;
  readonly node: number;
  readonly at: number;
}

/** Every line of every report of traffic that the panel took. */
const taken = (): readonly Reported[] =>
  allExchanges()
    .filter(({ what, status }) => what === 'POST users/traffic' && status === 200)
    .flatMap(({ sent, node, done }) =>
      report
        .parse(JSON.parse(sent))
        .data.map(({ user_id: customer, u: up, d: down }) => ({ customer, node, up, down, at: done })),
    );

export const rateOf = ({ rate }: TestNode, at: number): number =>
  typeof rate === 'string' ? Number(rate) : rateAt(rate, Number(localTime(at / 1000).slice(11, 13)));

export interface NodeBook {
  readonly reports: number;
  /** What was fetched through it, and what it says went through it. */
  readonly fetched: Bytes;
  readonly reported: Bytes;
  readonly problems: readonly string[];
}

/** How much a node may count beside what went through the tunnel. The program of the customer says some words as well. */
const overhead = (bytes: number): number => 2048 + bytes / 1000;

/** Compares what a node reported with what was fetched through it. Without the one who was not let through by a rule. */
export function bookOf(node: TestNode): NodeBook {
  const lines = taken().filter((line) => line.node === node.id && line.customer !== people.ruleBreaker.id);
  const byCustomer = new Map<number, Bytes>();
  for (const line of lines) byCustomer.set(line.customer, plus(byCustomer.get(line.customer) ?? none, line));
  const customers = new Set(byCustomer.keys());
  for (const key of fetched.keys()) if (key.endsWith(` on ${node.id}`)) customers.add(Number.parseInt(key, 10));
  const problems = [...customers].flatMap((customer) => {
    const [want, got] = [fetched.get(keyOf(customer, node.id)) ?? none, byCustomer.get(customer) ?? none];
    const fits = (['up', 'down'] as const).every(
      (way) => got[way] >= want[way] && got[way] - want[way] <= overhead(want[way]),
    );
    return fits
      ? []
      : [
          `${customerCalled(customer)}, fetched ${want.down} and sent ${want.up} bytes, and the node reported ${got.down} and ${got.up}`,
        ];
  });
  const sum = (all: Iterable<Bytes>): Bytes => [...all].reduce(plus, none);
  return {
    reports: new Set(lines.map(({ at }) => at)).size,
    fetched: sum([...customers].map((customer) => fetched.get(keyOf(customer, node.id)) ?? none)),
    reported: sum(byCustomer.values()),
    problems,
  };
}

/**
 * Waits until the nodes have reported everything that was fetched, or had the time for it: what is missing then is for
 * `bookOf` to find. After that they get one more cycle, so that something that is reported twice is seen as well.
 */
export async function untilReported(cycles: number): Promise<void> {
  const end = Date.now() + cycles * period * 1000;
  while (Date.now() < end && nodes.some((node) => bookOf(node).problems.length > 0)) await wait(200);
  await untilAllAsked(Date.now());
  // a node asks and reports at the same time, and says the last of it a little later
  await wait(1000);
}

interface Booked {
  raw: number;
  up: number;
  down: number;
  lines: number;
}

/** What the customers' accounts have to show for the reports that the panel took. */
function expected(): ReadonlyMap<number, Booked> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const booked = new Map<number, Booked>();
  for (const { customer, node, up, down, at } of taken()) {
    const found = byId.get(node);
    const rate = found ? rateOf(found, at) : 1;
    const before = booked.get(customer) ?? { raw: 0, up: 0, down: 0, lines: 0 };
    booked.set(customer, {
      raw: before.raw + up + down,
      up: before.up + up * rate,
      down: before.down + down * rate,
      lines: before.lines + 1,
    });
  }
  return booked;
}

/** Customers whose traffic several nodes report at the same moment. */
const onManyNodes: ReadonlySet<number> = new Set(
  Object.values(people)
    .filter((person) => person !== people.slow && person !== people.oneDevice)
    .map(({ id }) => id),
);

export interface Accounts {
  readonly customers: number;
  readonly problems: readonly string[];
  /** The same for customers who used many nodes at once. */
  readonly atOnce: readonly string[];
}

/** Compares the accounts of the customers, and how much each node is said to have carried, with the reports. */
export async function checkAccounts(session: Session): Promise<Accounts> {
  const [problems, atOnce]: [string[], string[]] = [[], []];
  const want = expected();
  const rows = await session.rows('SELECT id, u, d, transfer_total, transfer_today FROM user WHERE transfer_total > 0');
  const found = new Map(rows.map((row) => [Number(row['id']), row]));
  for (const customer of new Set([...want.keys(), ...found.keys()])) {
    const { raw, up, down, lines } = want.get(customer) ?? { raw: 0, up: 0, down: 0, lines: 0 };
    const row = found.get(customer) ?? {};
    const numbers = [
      ['sent', Number(row['u'] ?? 0), up, lines],
      ['fetched', Number(row['d'] ?? 0), down, lines],
      ['today', Number(row['transfer_today'] ?? 0), up + down, lines * 2],
      ['in all', Number(row['transfer_total'] ?? 0), raw, 0],
    ] as const;
    // each line of a report is rounded to a whole number of bytes
    const wrong = numbers.filter(([, is, should, tolerance]) => Math.abs(is - should) > tolerance);
    if (wrong.length === 0) continue;
    const said = wrong.map(([what, is, should]) => `${what} ${is} instead of ${Math.round(should)}`).join(', ');
    (onManyNodes.has(customer) ? atOnce : problems).push(`${customerCalled(customer)}: ${said}`);
  }
  const carried = await session.rows('SELECT id, node_bandwidth FROM node');
  for (const row of carried) {
    const should = taken()
      .filter(({ node }) => node === Number(row['id']))
      .reduce((sum, line) => sum + total(line), 0);
    const is = Number(row['node_bandwidth']);
    if (is !== should)
      problems.push(`node ${Number(row['id'])} is said to have carried ${is} bytes instead of ${should}`);
  }
  return { customers: want.size, problems, atOnce };
}

/** The same traffic once more, by the hour. */
export async function checkHours(session: Session): Promise<Accounts> {
  const [problems, atOnce]: [string[], string[]] = [[], []];
  const want = expected();
  const rows = await session.rows('SELECT user_id, `usage` FROM hourly_usage');
  const found = new Map<number, number>();
  for (const row of rows) {
    const hours = z
      .record(z.string(), z.number())
      .or(z.array(z.number()))
      .parse(JSON.parse(String(row['usage'])));
    const id = Number(row['user_id']);
    found.set(
      id,
      Object.values(hours).reduce((sum: number, hour: number) => sum + hour, found.get(id) ?? 0),
    );
  }
  for (const [customer, { raw }] of want) {
    const is = found.get(customer) ?? 0;
    if (is === raw) continue;
    (onManyNodes.has(customer) ? atOnce : problems).push(`${customerCalled(customer)}: ${is} instead of ${raw}`);
  }
  return { customers: want.size, problems, atOnce };
}
