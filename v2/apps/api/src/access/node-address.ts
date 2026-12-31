import { isIP } from 'node:net';
import type { Unit } from '@panel/db';

/**
 * Whether an address is the one of a node. Many customers reach the panel through a node, so such an address does not
 * tell them apart. `address` is as `canonicalAddress` writes it.
 */
export async function belongsToNode(db: Unit, address: string): Promise<boolean> {
  const column = isIP(address) === 6 ? 'ipv6' : 'ipv4';
  return (await db.selectFrom('node').select('id').where(column, '=', address).limit(1).execute()).length > 0;
}
