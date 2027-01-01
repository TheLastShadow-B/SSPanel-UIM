import type { Unit } from '@panel/db';
import { z } from 'zod';

const windowSeconds = 90;
const row = z.object({ node_id: z.int(), users: z.coerce.number().int() });

/**
 * How many different customers each node has, by what the nodes reported in the last 90 seconds. Somebody with two
 * devices counts once, and somebody who uses two nodes counts on both. A node without customers is not in it.
 */
export async function usersOnline(db: Unit, now: number, node?: number): Promise<ReadonlyMap<number, number>> {
  let query = db
    .selectFrom('online_log')
    .select(['node_id', (log) => log.fn.count('user_id').distinct().as('users')])
    .where('last_time', '>', now - windowSeconds)
    .groupBy('node_id');
  if (node !== undefined) query = query.where('node_id', '=', node);
  const rows = (await query.execute()).map((found) => row.parse(found));
  return new Map(rows.map(({ node_id, users }) => [node_id, users]));
}
