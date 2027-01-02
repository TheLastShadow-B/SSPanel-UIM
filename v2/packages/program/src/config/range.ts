import { isIP } from 'node:net';

/** An address, or a range such as 192.0.2.0/24. Undefined when it is neither. A range that holds everything is not one. */
export function parseRange(text: string): { readonly address: string; readonly bits: number } | undefined {
  const [address = '', bits, ...more] = text.split('/');
  const most = isIP(address) === 6 ? 128 : 32;
  if (isIP(address) === 0 || more.length > 0) return undefined;
  if (bits === undefined) return { address, bits: most };
  return /^\d{1,3}$/.test(bits) && Number(bits) >= 1 && Number(bits) <= most
    ? { address, bits: Number(bits) }
    : undefined;
}

export const isRange = (text: string): boolean => parseRange(text) !== undefined;
