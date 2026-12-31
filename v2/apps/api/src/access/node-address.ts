import { isIP } from 'node:net';
import type { Clock } from '@panel/core';
import type { Database, Unit } from '@panel/db';
import { canonicalAddress } from './address.ts';

/**
 * Whether an address is the one of a node. Many customers reach the panel through a node, so such an address does not
 * tell them apart. `address` is as `canonicalAddress` writes it.
 */
export async function belongsToNode(db: Unit, address: string): Promise<boolean> {
  const column = isIP(address) === 6 ? 'ipv6' : 'ipv4';
  return (await db.selectFrom('node').select('id').where(column, '=', address).limit(1).execute()).length > 0;
}

/** How old the list may be. */
const readEveryMs = 10_000;

/**
 * The addresses of all nodes, kept in memory: for what has to be decided for every request of a flood, before the
 * database is asked. A new node is in it after some seconds.
 */
export class NodeAddresses {
  readonly #database: Database;
  readonly #realTime: Clock;
  #addresses: ReadonlySet<string> | undefined;
  #readAt = Number.NEGATIVE_INFINITY;
  #reading: Promise<void> | undefined;

  constructor(database: Database, realTime: Clock) {
    this.#database = database;
    this.#realTime = realTime;
  }

  /** `address` is as `canonicalAddress` writes it. Only the first question of all waits for the database. */
  async has(address: string): Promise<boolean> {
    const now = this.#realTime.now().getTime();
    if (now - this.#readAt >= readEveryMs) {
      this.#readAt = now;
      this.#reading = this.#read();
    }
    if (!this.#addresses) await this.#reading;
    return this.#addresses?.has(address) ?? false;
  }

  async #read(): Promise<void> {
    try {
      const nodes = await this.#database.unit().selectFrom('node').select(['ipv4', 'ipv6']).execute();
      this.#addresses = new Set(nodes.flatMap(({ ipv4, ipv6 }) => [ipv4, ipv6].map(canonicalAddress)));
    } catch {
      // the old list goes on; whatever needs the database next says that it is away
    }
  }
}
