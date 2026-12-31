import { addressKinds, firstOfAddressKinds, firstSeeded } from './customers.ts';
import { moment } from './moment.ts';
import type { Random } from './random.ts';
import type { Row } from './table.ts';

/**
 * Addresses that count as a device. The old panel counts only addresses that everyone can reach, and none of
 * those may stand in this repository. So these are multicast addresses and the block 3fff::/20, which exists for
 * documentation: PHP takes both for addresses that everyone can reach, and nobody has them.
 */
const v4 = (customer: number, network: number, host = 1): string => `::ffff:239.${network}.${customer}.${host}`;
const v6 = (customer: number, network = 0, host = 1): string => `3fff:0:${customer}:${network}::${host}`;

/** Addresses of our own relays. They do not count when the setting `iplimit_ignore_ips` has them. */
export const ownAddresses = ['239.9.9.9', '3fff:9:9::9'] as const;

type Seen = readonly [customer: number, address: string, secondsAgo?: number, node?: number];

const written: readonly Seen[] = [
  [41, v4(41, 1)],
  [42, v4(42, 1)],
  [42, v4(42, 2)],
  [43, v4(43, 1)],
  [43, v4(43, 2)],
  [44, v4(44, 1)],
  [44, v4(44, 2)],
  [44, v4(44, 3)],
  [45, v4(45, 1, 1)],
  [45, v4(45, 1, 200)],
  [46, v6(46, 0, 1)],
  [46, '3fff:0:46:0:ffff:ffff:ffff:ffff'],
  [47, v6(47, 1)],
  [47, v6(47, 2)],
  [48, v4(48, 1)],
  [48, v6(48)],
  [49, v4(49, 1)],
  [49, v4(49, 2), 90],
  [50, v4(50, 1)],
  [50, v4(50, 2), 89],
  [51, v4(51, 1), 10, 5],
  [51, v4(51, 1), 20, 6],
  [52, v4(52, 1)],
  [52, v4(52, 2), -60],
  [53, v4(53, 1)],
  [53, v4(53, 2)],
  [54, v4(54, 1)],
  [54, `::ffff:${ownAddresses[0]}`],
  [55, v4(55, 1)],
  [55, ownAddresses[1]],
  [56, v4(56, 1)],
  [56, v4(56, 2)],
  [57, v4(57, 1), 7200],
  [57, v4(57, 2), 91],
  ...[1, 2, 3, 4, 5].map((network): Seen => [58, v4(58, network)]),
  // a second report of this address moves the time and leaves the first time as it is
  [2, '::ffff:192.0.2.50', 300, 5],
  ...addressKinds.flatMap((address, index): readonly Seen[] => [
    [firstOfAddressKinds + index, v6(firstOfAddressKinds + index)],
    [firstOfAddressKinds + index, address],
  ]),
];

export function online(random: Random, customers: number): readonly Row<'online_log'>[] {
  const seeded: Seen[] = [];
  for (let customer = firstSeeded; customer < firstSeeded + customers; customer++) {
    for (let network = 1; network <= random.pick([0, 0, 1, 1, 2, 3, 4]); network++) {
      const address = random.percent(70)
        ? `::ffff:239.${100 + network}.${customer % 256}.${random.whole(1, 254)}`
        : `3fff:1:${network}:${customer.toString(16)}::${random.hex(4)}`;
      seeded.push([customer, address, random.whole(0, 180), random.whole(1, 8)]);
    }
  }
  return [...written, ...seeded].map(([customer, address, secondsAgo = 30, node = 5], index) => ({
    id: String(index + 1),
    user_id: String(customer),
    ip: address,
    node_id: String(node),
    first_time: String(moment - 86_400),
    last_time: String(moment - secondsAgo),
  }));
}
