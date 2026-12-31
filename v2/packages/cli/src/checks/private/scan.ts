/** Address blocks that are not public, or that exist for documentation: first address and prefix length. */
const harmless: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

const toNumber = (address: string): number => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

function isPublic(address: string): boolean {
  if (address.split('.').some((part) => Number(part) > 255)) return false;
  const value = toNumber(address);
  return !harmless.some(([first, length]) => {
    const size = 2 ** (32 - length);
    return Math.floor(value / size) === Math.floor(toNumber(first) / size);
  });
}

const fourNumbers = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\d|\.\d)/g;
const privateKey = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/;

const escape = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * What in this text must not be in a public repository: the line and the kind of thing. The thing
 * itself is left out, because the output of a check can be public too.
 */
export function scan(text: string, aliases: readonly string[]): { line: number; kind: string }[] {
  const names = aliases.map((alias) => new RegExp(`(?<![a-z0-9])${escape(alias)}(?![a-z0-9])`, 'i'));
  return text.split('\n').flatMap((content, index) => {
    const kinds: string[] = [];
    if ((content.match(fourNumbers) ?? []).some(isPublic)) kinds.push('a public IPv4 address');
    if (privateKey.test(content)) kinds.push('a private key');
    if (names.some((name) => name.test(content))) kinds.push('the SSH alias of a real machine');
    return kinds.map((kind) => ({ line: index + 1, kind }));
  });
}
