import { BlockList, isIP } from 'node:net';

const familyOf = (address: string): 'ipv4' | 'ipv6' => (isIP(address) === 6 ? 'ipv6' : 'ipv4');

/** An IPv4 address that arrived on a socket for both kinds is written ::ffff:192.0.2.1 there. */
const plain = (address: string): string => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;

/** The eight groups of an IPv6 address, as `URL` writes it, without the zeros that it leaves out. */
function groupsOf(address: string): readonly string[] {
  const [start = '', end] = address.split('::');
  const [left, right] = [start, end ?? ''].map((part) => (part === '' ? [] : part.split(':')));
  const zeros = end === undefined ? 0 : 8 - (left?.length ?? 0) - (right?.length ?? 0);
  return [...(left ?? []), ...Array.from({ length: zeros }, () => '0'), ...(right ?? [])];
}

/** What stands before an IPv4 address in an IPv6 one: written by a system with one socket for both, or by a translator. */
const carriers = ['0:0:0:0:0:ffff', '64:ff9b:0:0:0:0'];

/**
 * The one way to write an address, so that two can be compared: 2001:DB8:0::1 and 2001:db8::1 are the same. An IPv6
 * address that carries an IPv4 address is that IPv4 address.
 */
export function canonicalAddress(address: string): string {
  // the network card that some systems add to an address is not a part of it
  const [bare = ''] = plain(address).split('%');
  if (isIP(bare) !== 6) return bare;
  const written = new URL(`http://[${bare}]`).hostname.slice(1, -1);
  const groups = groupsOf(written);
  if (!carriers.includes(groups.slice(0, 6).join(':'))) return written;
  return groups
    .slice(6)
    .flatMap((group) => [Number.parseInt(group, 16) >> 8, Number.parseInt(group, 16) & 255])
    .join('.');
}

/**
 * What one sender can choose addresses from: an IPv4 address, or an IPv6 network of 64 bits, which is what one
 * connection gets. `address` is as `canonicalAddress` writes it.
 */
export const networkOf = (address: string): string =>
  isIP(address) === 6 ? `${groupsOf(address).slice(0, 4).join(':')}::/64` : address;

/**
 * The IPv6 network of 48 bits around an address: 65,536 of the networks above, and often given to one person. Wider
 * ones belong to a provider with many customers. An IPv4 address has nothing like it: its neighbours are strangers.
 */
export const siteOf = (address: string): string | undefined =>
  isIP(address) === 6 ? `${groupsOf(address).slice(0, 3).join(':')}::/48` : undefined;

/** An address, or a range such as 192.0.2.0/24. Undefined when it is neither. A range that holds everything is not one. */
function parseRange(text: string): { readonly address: string; readonly bits: number } | undefined {
  const [address = '', bits, ...more] = text.split('/');
  const most = isIP(address) === 6 ? 128 : 32;
  if (isIP(address) === 0 || more.length > 0) return undefined;
  if (bits === undefined) return { address, bits: most };
  return /^\d{1,3}$/.test(bits) && Number(bits) >= 1 && Number(bits) <= most
    ? { address, bits: Number(bits) }
    : undefined;
}

export const isRange = (text: string): boolean => parseRange(text) !== undefined;

/** Finds the address of whoever sent a request, from the other end of the connection and from X-Forwarded-For. */
export type AddressOf = (peer: string, forwardedFor: string | null) => string;

/**
 * Anybody can write anything into X-Forwarded-For, so it is believed only as far as servers of our own wrote it: from
 * the right, where each one added whom it was talking to, up to the first address that is not in the list. That text
 * is returned as it was sent. Something that is no address ends the search.
 */
export function addressFinder(trusted: readonly string[]): AddressOf {
  const own = new BlockList();
  for (const range of trusted) {
    const parsed = parseRange(range);
    if (!parsed) throw new Error('not an address or a range of addresses');
    own.addSubnet(parsed.address, parsed.bits, familyOf(parsed.address));
  }
  const isOwn = (address: string): boolean => own.check(plain(address), familyOf(plain(address)));

  return (peer, forwardedFor) => {
    let found = plain(peer);
    for (const entry of (forwardedFor ?? '').split(',').reverse()) {
      const next = entry.trim();
      if (!isOwn(found) || isIP(next) === 0) break;
      found = next;
    }
    return found;
  };
}
