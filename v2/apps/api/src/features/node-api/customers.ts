import { phpTime } from '@panel/legacy';
import { oneByOne } from '../../load/pieces.ts';
import { nobody, refused, unlessKnown } from './answer.ts';
import { customerLists } from './customer-lists.ts';
import type { NodeCall } from './mount.ts';
import { forNode } from './node.ts';

/** The answers can be a megabyte each, and many of them are ready at once. */
const turnToAnswer = oneByOne();

/** GET /mod_mu/users: whom the node lets in. That it asks is also the sign that it is alive. */
export const customers = ({ query, request, db, services }: NodeCall) =>
  forNode(db, query.get('node_id'), async (node) => {
    const seconds = phpTime(services.clock.now());
    await db.updateTable('node').set({ node_heartbeat: seconds }).where('id', '=', node.id).execute();
    if (node.node_bandwidth_limit !== 0n && node.node_bandwidth_limit <= node.node_bandwidth) {
      return refused('Node out of bandwidth.');
    }
    const lists = await customerLists(services);
    // no list is written for a node that has given up in the meantime
    if (request.signal.aborted) return nobody;
    const list = await lists.for(node);
    await turnToAnswer();
    return unlessKnown(request, list);
  });
