import type { Unit } from '@panel/db';
import { fromPhpJson } from '@panel/legacy';
import { z } from 'zod';
import type { Customer } from './customer.ts';
import type { SubscribedNode } from './format.ts';

const row = z.object({
  name: z.string(),
  sort: z.int().min(0),
  server: z.string(),
  custom_config: z.string(),
});

/**
 * The nodes that a customer sees: those that are not hidden, not above the class, of no group or of the customer's
 * own, and with traffic left. An administrator sees every group, but no node above the own class.
 *
 * The app shows them in this order. The number of the node only decides between two of the same name.
 */
export async function nodesOf(db: Unit, customer: Customer): Promise<SubscribedNode[]> {
  const rows = await db
    .selectFrom('node')
    .select(['name', 'sort', 'server', 'custom_config'])
    .where('type', '=', 1)
    .where('node_class', '<=', customer.class)
    .where((node) =>
      node.and([
        ...(customer.is_admin === 0 ? [node('node_group', 'in', [0, customer.node_group])] : []),
        node.or([
          node('node_bandwidth_limit', '=', '0'),
          node('node_bandwidth', '<', node.ref('node_bandwidth_limit')),
        ]),
      ]),
    )
    .orderBy('node_class')
    .orderBy('name')
    .orderBy('id')
    .execute();
  return rows.map((found) => {
    const { name, sort, server, custom_config: settings } = row.parse(found);
    return { name, kind: sort, server, settings: fromPhpJson(settings) };
  });
}
