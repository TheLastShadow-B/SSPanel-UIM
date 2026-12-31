import { BlockList, isIPv4, isIPv6 } from 'node:net';

/** One way of writing for each address: four numbers with dots, or eight groups with colons and without zeros in front. */
function plain(address: string): string | undefined {
  if (isIPv4(address)) return address;
  // isIPv6() also takes one with the name of an interface behind it, such as fe80::1%eth0
  if (!isIPv6(address) || /[.%]/.test(address)) return undefined;
  const [before = [], after] = address.split('::').map((half) => (half === '' ? [] : half.split(':')));
  const all = after ? [...before, ...Array<string>(8 - before.length - after.length).fill('0'), ...after] : before;
  return all.map((group) => Number.parseInt(group, 16).toString(16)).join(':');
}

/**
 * Addresses that cannot be somebody on the Internet: private ones, those of the machine itself, those for examples and
 * so on, from the tables in RFC 6890. PHP 8.4 draws the line here for FILTER_FLAG_GLOBAL_RANGE.
 */
const notPublic = new BlockList();
for (const range of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '240.0.0.0/4',
]) {
  const [address = '', bits] = range.split('/');
  notPublic.addSubnet(address, Number(bits), 'ipv4');
}
for (const range of ['::/127', '100::/64', '2001::/23', '2001:db8::/32', '2002::/16', 'fc00::/7', 'fe80::/10']) {
  const [address = '', bits] = range.split('/');
  notPublic.addSubnet(address, Number(bits), 'ipv6');
}

/** Says which device an address stands for. Undefined when it is not counted. */
export type DeviceOf = (address: string) => string | undefined;

/**
 * What the limit of devices counts. One customer's line shows up as many addresses: a mobile network gives out another
 * IPv4 address of the same /24 for each connection, and an IPv6 address changes inside its /64. So a device is such a
 * range. An address that is not public is not counted, and neither is one of `ignored`: those are the exits of the
 * panel's own relays. An entry there that is no address, or an IPv4 address written as IPv6, matches nothing.
 *
 * Takes the text that the database writes. An IPv4 address is `::ffff:192.0.2.1` there, and any other IPv6 address
 * with dots in it belongs to nobody.
 */
export function deviceFinder(ignored: readonly string[]): DeviceOf {
  const own = new Set(ignored.map(plain));
  return (address) => {
    const found = plain(address.replace(/^::ffff:(?=[0-9]+\.)/, ''));
    if (found === undefined || own.has(found)) return undefined;
    if (isIPv4(found)) {
      return notPublic.check(found) ? undefined : `${found.split('.').slice(0, 3).join('.')}.0/24`;
    }
    return notPublic.check(found, 'ipv6') ? undefined : `${found.split(':').slice(0, 4).join(':')}::/64`;
  };
}
