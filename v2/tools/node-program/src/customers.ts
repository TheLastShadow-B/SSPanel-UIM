import { nodes, nodeCalled, portOf } from './nodes.ts';

const gib = 1024n ** 3n;
type Values = Readonly<Record<string, string>>;

export interface TestCustomer {
  readonly id: number;
  readonly name: string;
  /** What is different from an ordinary customer from the start. */
  readonly values: Values;
  /** What happens to the customer after the app got its file, and before the nodes ask who may connect. */
  readonly then?: Values;
}

/** One customer for each node, who uses no other, so that what is booked for one tells what the node reported. */
export const ownCustomer = (node: number): number => 100 + node;
const own: readonly TestCustomer[] = nodes.map(({ id, name }) => ({
  id: ownCustomer(id),
  name: `uses only ${name}`,
  values: {},
}));

/** Customers who stand for something. */
export const people = {
  everywhere: { id: 201, name: 'uses every node', values: {} },
  banned: { id: 202, name: 'is banned', values: {}, then: { is_banned: '1', banned_reason: 'made up' } },
  expired: { id: 203, name: 'has expired', values: {}, then: { class_expire: '2026-01-01 00:00:00' } },
  usedUp: {
    id: 204,
    name: 'is out of traffic',
    values: {},
    then: { u: String(60n * gib), d: String(40n * gib) },
  },
  lowLevel: { id: 205, name: 'has too low a level', values: {}, then: { class: '0' } },
  otherGroup: { id: 206, name: 'is in another group', values: {}, then: { node_group: '2' } },
  twoDevices: { id: 207, name: 'may use one device and uses two', values: { node_iplimit: '1' } },
  oneDevice: { id: 208, name: 'may use one device and uses one', values: { node_iplimit: '1' } },
  slow: { id: 209, name: 'has a limit of speed', values: { node_speedlimit: '8' } },
  ruleBreaker: { id: 210, name: 'opens what a rule forbids', values: {} },
  bannedLater: { id: 211, name: 'is banned while the nodes run', values: {} },
  addedLater: { id: 212, name: 'is added while the nodes run', values: {} },
} as const satisfies Readonly<Record<string, TestCustomer>>;

/** They had the app's file from before, and may not connect any more. */
export const refused = [people.banned, people.expired, people.usedUp, people.lowLevel, people.otherGroup];

/** So that the lists are longer than the customers who do something. */
const bystanders: readonly TestCustomer[] = Array.from({ length: 40 }, (_, index) => ({
  id: 301 + index,
  name: 'never connects',
  values: { node_speedlimit: String((index % 4) * 50), ...(index % 10 === 9 && { is_banned: '1' }) },
}));

export const customers: readonly TestCustomer[] = [...own, ...Object.values<TestCustomer>(people), ...bystanders];

/** Whose app has a file. */
export const withApp: readonly TestCustomer[] = [...own, ...Object.values<TestCustomer>(people)];

/** The apps take the port and the method for Shadowsocks from the customer. A node has one port, so all have the same. */
export const shared: Values = { port: String(portOf(nodeCalled('Shadowsocks').id)), method: 'aes-128-gcm' };

export const uuidOf = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
export const passwordOf = (id: number): string => `made-up-password-${id}`;
export const tokenOf = (id: number): string => `made-up-token-${id}`;
