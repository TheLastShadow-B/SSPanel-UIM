import { BlockList, isIPv6 } from 'node:net';
import { addresses, scan } from '../private/scan.ts';

/** IPv6 blocks that nobody has: for documentation, for tests, or for use inside a network. */
const harmless = new BlockList();
for (const [first, length] of [
  ['2001:db8::', 32],
  ['2001::', 23],
  // 192.0.2.x in the form of 6to4
  ['2002:c000:200::', 40],
  ['3fff::', 20],
] as const) {
  harmless.addSubnet(first, length, 'ipv6');
}

/** Names of the documentation, and names of files, which look like names of machines. */
const madeUp = /(^|\.)example(\.(com|net|org))?$|\.(css|ico|lock|torrent|tpl|txt)$/i;

const names = /(?<![\w@%\\.-])(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)+[a-z]{2,}(?![\w-])/gi;
/** An e-mail address, also as it stands in the address of a request, with its domain apart. */
const mails = /[\w.+-]+(?:@|%40)((?:[a-z0-9_-]+\.)+[a-z]{2,})(?![\w-])/gi;
const sixes = /(?<![\w:.])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:])/gi;

const isReal = (address: string): boolean =>
  isIPv6(address) && /^[23]/.test(address.padStart(4, '0')) && !harmless.check(address, 'ipv6');

/** Every address and name in this text, each exactly as it stands there. */
export const written = (text: string): ReadonlySet<string> =>
  new Set([...addresses(text), ...[names, mails, sixes].flatMap((pattern) => text.match(pattern) ?? [])]);

/** Addresses and names in this text that could belong to somebody, except those that are `accepted`. */
export function outside(
  text: string,
  accepted: ReadonlySet<string> = new Set(),
): readonly { readonly line: number; readonly what: string }[] {
  return [
    ...scan(text, [], accepted).map(({ line, kind }) => ({ line, what: kind })),
    ...text.split('\n').flatMap((content, index) => {
      const found = [
        ...(content.match(names) ?? [])
          .filter((name) => !madeUp.test(name) && !accepted.has(name))
          .map(() => 'a name that is not made up'),
        ...[...content.matchAll(mails)]
          .filter(([whole, domain = '']) => !madeUp.test(domain) && !accepted.has(whole))
          .map(() => 'an e-mail address that is not made up'),
        ...(content.match(sixes) ?? [])
          .filter((address) => isReal(address) && !accepted.has(address))
          .map(() => 'a public IPv6 address'),
      ];
      return [...new Set(found)].map((what) => ({ line: index + 1, what }));
    }),
  ];
}
