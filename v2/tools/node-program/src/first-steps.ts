import { use } from './books.ts';
import { ownCustomer, people, refused } from './customers.ts';
import { fetchThrough, isOpen, type Fetched } from './fetch.ts';
import { allExchanges } from './front.ts';
import { nodes, type TestNode } from './nodes.ts';
import { firstDoors } from './programs.ts';
import type { PointName } from './results.ts';
import { blame, patience, point, quick, say, seconds, tryAll } from './steps.ts';
import { forbiddenName } from './target.ts';
import { until, untilAllAsked } from './waiting.ts';
import { deviceNode, slowNodes, wayOf, waysOf, type Way } from './ways.ts';

/** Waits until XrayR has all its nodes, and the client programs listen. */
export async function start(): Promise<void> {
  await untilAllAsked(0, 40);
  await until('the client programs are there', 20, async () =>
    (await Promise.all(firstDoors.map(({ host, port }) => isOpen(host, port)))).every(Boolean) ? true : undefined,
  );
  say('every node and every client program is there');
}

/** What went wrong in the first traffic with those of whom more is asked later. */
export interface FirstTraffic {
  readonly devices: readonly string[];
  /** The one who is added later has to be refused now, and the one who is banned later has to get through. */
  readonly added: readonly string[];
  readonly banned: readonly string[];
}

/** Everybody uses the nodes at the same time. */
export async function firstTraffic(): Promise<FirstTraffic> {
  const own = async (node: TestNode): Promise<void> => {
    const { ok } = await use(wayOf(ownCustomer(node.id), node), { up: 150_000, down: 1_000_000 });
    if (!ok) blame(node, `its own customer got nothing with ${node.client}`);
  };
  const byXray = async (way: Way): Promise<void> => {
    if (!(await use(way, quick)).ok) blame(way.node, 'the customer with Xray got nothing');
  };
  const forbidden = async (way: Way): Promise<void> => {
    const { ok } = await fetchThrough(way.door, { up: 100, down: 100, patience, name: forbiddenName });
    if (ok) blame(way.node, 'let through what a rule forbids');
  };
  const { everywhere, ruleBreaker, twoDevices, oneDevice, bannedLater, addedLater } = people;
  const [outside, , , , devicesIn, added, banned] = await Promise.all([
    tryAll(
      refused.flatMap(({ id }) => waysOf(id)),
      'fail',
    ),
    Promise.all(nodes.map(own)),
    Promise.all(waysOf(everywhere.id).map(byXray)),
    Promise.all(waysOf(ruleBreaker.id).map(forbidden)),
    tryAll(
      [wayOf(twoDevices.id, deviceNode), wayOf(twoDevices.id, deviceNode, 'second'), ...waysOf(oneDevice.id)],
      'pass',
    ),
    tryAll(waysOf(addedLater.id), 'fail'),
    tryAll(waysOf(bannedLater.id), 'pass'),
  ]);
  point('refused', outside, `${refused.length} customers on ${nodes.length} nodes`);
  return { devices: devicesIn, added, banned };
}

const megabit = 1_000_000 / 8;

/** A limit lets so much through at once, and the rest at its speed. */
function limited(
  name: PointName,
  mbps: number,
  bytes: number,
  slow: readonly Fetched[],
  fast: readonly Fetched[],
): void {
  const least = ((bytes - Math.max(mbps * megabit, 768 * 1024)) / (mbps * megabit)) * 1000 * 0.9;
  const problems = [
    ...slow.filter(({ ok }) => !ok).map(() => 'got nothing'),
    ...slow
      .filter(({ ok, ms }) => ok && ms < least)
      .map(({ ms }) => `took ${seconds(ms)} instead of ${seconds(least)}`),
    // without this, a slow machine would look like a limit
    ...fast.filter(({ ok, ms }) => !ok || ms > least / 2).map(({ ms }) => `without the limit it took ${seconds(ms)}`),
  ];
  const times = (all: readonly Fetched[]): string => all.map(({ ms }) => seconds(ms)).join(' and ');
  point(name, problems, `at ${mbps} Mbit/s ${times(slow)}, without ${times(fast)}`);
}

/**
 * These take the longest. They begin right after a report and are over before the next one: only what does not flow
 * during a report can be compared to the byte.
 */
export async function speeds(): Promise<void> {
  await untilAllAsked(Date.now());
  const [forCustomer, forNode] = [3_000_000, 5_000_000];
  const limitedNodes = nodes.filter(({ speedLimit }) => speedLimit > 0);
  const fetch = (customer: number, node: TestNode, down: number) => use(wayOf(customer, node), { up: 1000, down });
  const [slowCustomers, slowNode, fast] = await Promise.all([
    Promise.all(slowNodes.map((node) => fetch(people.slow.id, node, forCustomer))),
    Promise.all(limitedNodes.map((node) => fetch(ownCustomer(node.id), node, forNode))),
    Promise.all(slowNodes.map((node) => fetch(ownCustomer(node.id), node, forNode))),
  ]);
  limited('customerSpeed', Number(people.slow.values.node_speedlimit), forCustomer, slowCustomers, fast);
  limited('nodeSpeed', limitedNodes[0]?.speedLimit ?? 0, forNode, slowNode, fast);
}

const usersIn = (answer: string): readonly number[] => [...answer.matchAll(/"id":(\d+)/g)].map(([, id]) => Number(id));

/** What the panel said last to each node, where it said something. */
function lastLists(): ReadonlyMap<number, readonly number[]> {
  const lists = new Map<number, readonly number[]>();
  for (const { node, what, status, answer } of allExchanges()) {
    if (what === 'GET users' && status === 200) lists.set(node, usersIn(answer));
  }
  return lists;
}

/** One customer came from more devices than allowed, and one from as many. The nodes reported it a cycle ago. */
export async function devices(before: readonly string[]): Promise<void> {
  const { twoDevices, oneDevice } = people;
  const lists = lastLists();
  const problems = nodes.flatMap(({ id, name }) => [
    ...(lists.get(id)?.includes(twoDevices.id) ? [`${name} still has the one with two devices`] : []),
    ...(lists.get(id)?.includes(oneDevice.id) ? [] : [`${name} does not have the one with one device`]),
  ]);
  const [out, stays] = await Promise.all([tryAll(waysOf(twoDevices.id), 'fail'), tryAll(waysOf(oneDevice.id), 'pass')]);
  point('devices', [...before, ...problems, ...out, ...stays], 'known to every node after one cycle');
}

/** A cycle in which nothing changes. */
export async function quiet(): Promise<void> {
  const since = Date.now();
  await untilAllAsked(since);
  const asked = allExchanges().filter(
    ({ at, what }) => at >= since && what.startsWith('GET ') && !what.includes('probe'),
  );
  const full = asked.filter(({ status }) => status !== 304);
  const kinds = [...new Set(full.map(({ what, status }) => `${what} ${status}`))];
  point(
    'quiet',
    full.length > 0 ? [`${full.length} of ${asked.length} were not: ${kinds.join(', ')}`] : [],
    `${asked.length} answers`,
  );
}
