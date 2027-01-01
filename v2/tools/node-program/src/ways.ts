import { customers, ownCustomer, people, refused, type TestCustomer } from './customers.ts';
import { environment } from './environment.ts';
import type { Door } from './fetch.ts';
import { nodeCalled, nodes, type TestNode } from './nodes.ts';

/** Clash on one device, Clash on a second one, and Xray. */
export type Program = 'clash' | 'second' | 'xray';

const addresses: Readonly<Record<Program, string>> = {
  clash: environment.clientAddress,
  second: environment.secondAddressV6,
  xray: environment.xrayAddress,
};

/** One customer on one node, through one client program, which listens on a port of its own for this. */
export interface Way {
  readonly customer: number;
  readonly node: TestNode;
  readonly program: Program;
  readonly door: Door;
}

/** The node that the limit of devices is tried on. It is reached by IPv6, which has addresses that count as devices. */
export const deviceNode = nodeCalled('Trojan TCP TLS');
/** The nodes that a customer with a limit of speed is tried on. */
export const slowNodes = [nodeCalled('VLESS TCP TLS Vision'), nodeCalled('Hysteria 2')];
/** Any other node, to see that a customer is gone everywhere. */
export const otherNode = nodeCalled('VMess TCP');

const { everywhere, twoDevices, oneDevice, slow, ruleBreaker, bannedLater, addedLater } = people;
export const byIpv6: ReadonlySet<number> = new Set([twoDevices.id, oneDevice.id]);

const onEveryNode = ({ id }: TestCustomer) => nodes.map((node) => [id, node, node.client] as const);

const written: readonly (readonly [customer: number, node: TestNode, program: Program])[] = [
  ...nodes.map((node) => [ownCustomer(node.id), node, node.client] as const),
  // a second opinion on every node that Clash can use
  ...nodes.map((node) => [everywhere.id, node, 'xray'] as const),
  ...[...refused, ruleBreaker, bannedLater, addedLater].flatMap(onEveryNode),
  [twoDevices.id, deviceNode, 'clash'],
  [twoDevices.id, deviceNode, 'second'],
  [twoDevices.id, otherNode, 'clash'],
  [oneDevice.id, deviceNode, 'clash'],
  ...slowNodes.map((node) => [slow.id, node, 'clash'] as const),
];

const firstPort = 20_000;
export const ways: readonly Way[] = written.map(([customer, node, program], index) => ({
  customer,
  node,
  program,
  door: { host: addresses[program], port: firstPort + index },
}));

export const waysOf = (customer: number): readonly Way[] => ways.filter((way) => way.customer === customer);

export function wayOf(customer: number, node: TestNode, program: Program = node.client): Way {
  const found = ways.find((way) => way.customer === customer && way.node === node && way.program === program);
  if (!found) throw new Error(`customer ${customer} has no way to ${node.name} with ${program}`);
  return found;
}

/** What to call a customer in a message. */
export const customerCalled = (id: number): string =>
  `customer ${id}, who ${customers.find((one) => one.id === id)?.name ?? 'is unknown'}`;
