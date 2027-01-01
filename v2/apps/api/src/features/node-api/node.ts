import type { Unit } from '@panel/db';
import { phpArray } from '@panel/legacy';
import { z } from 'zod';
import type { RawReply } from '../../routing/raw.ts';
import { refused } from './answer.ts';

/** A whole number of 64 bits, which the database gives as text. */
export const int64 = z
  .string()
  .regex(/^[0-9]{1,20}$/)
  .transform((digits) => BigInt(digits));

/** Any other whole number of a table. None of those that nodes are told about can be negative. */
export const whole = z.int().min(0);

const row = z.object({
  id: z.string(),
  type: whole,
  sort: whole,
  server: z.string(),
  custom_config: z.string(),
  node_class: whole,
  node_group: whole,
  node_speedlimit: whole,
  node_bandwidth: int64,
  node_bandwidth_limit: int64,
  traffic_rate: z.string().regex(/^[0-9]+(\.[0-9]+)?$/),
  is_dynamic_rate: whole,
  dynamic_rate_type: whole,
  dynamic_rate_config: z.string(),
});
export type NodeRow = z.infer<typeof row>;

/**
 * Answers for the node that is asked about, or says that there is none or that it is hidden. The id is compared as the
 * text that was sent, and the database decides what is the same: `007` and `7abc` are node 7, `7.5` is none.
 */
export async function forNode(
  db: Unit,
  id: string | typeof phpArray | undefined,
  answer: (node: NodeRow) => Promise<RawReply> | RawReply,
): Promise<RawReply> {
  // the old panel looks for several nodes then, and fails
  if (id === phpArray) throw new Error('the id of the node is a list');
  const found =
    id === undefined
      ? undefined
      : await db
          .selectFrom('node')
          .select([
            'id',
            'type',
            'sort',
            'server',
            'custom_config',
            'node_class',
            'node_group',
            'node_speedlimit',
            'node_bandwidth',
            'node_bandwidth_limit',
            'traffic_rate',
            'is_dynamic_rate',
            'dynamic_rate_type',
            'dynamic_rate_config',
          ])
          .where('id', '=', id)
          .executeTakeFirst();
  if (!found) return refused('Node not found.');
  const node = row.parse(found);
  return node.type === 0 ? refused('Node is not enabled.') : answer(node);
}
