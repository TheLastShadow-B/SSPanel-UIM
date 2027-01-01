import { nodeConnectivity, nodeFilters, nodeId, nodeList, nodeStatusList, singleNode } from '@panel/contract';
import { ProblemError } from '../../errors/problem.ts';
import type { Feature } from '../../routing/feature.ts';
import { defineRoute, type Call } from '../../routing/route.ts';
import { connectivityOf } from './connectivity.ts';
import { matcher } from './filters.ts';
import { linesOfNodes } from './lines.ts';
import { usersOnline } from './online.ts';
import { describeNode, describeRow, describeStatus, listedRow, statusRow, wholeRow, type Around } from './row.ts';

/** What the other tables say about every node, or about one. The same few questions, however many nodes there are. */
async function around({ db, services, log }: Pick<Call, 'db' | 'services' | 'log'>, node?: number): Promise<Around> {
  const now = services.clock.now();
  const seconds = Math.floor(now.getTime() / 1000);
  return {
    now,
    zone: services.config.timeZone,
    online: await usersOnline(db, seconds, node),
    lines: await linesOfNodes(db, { now: seconds, log, ...(node !== undefined && { node }) }),
  };
}

const list = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes',
    access: { module: 'nodes', level: 'read' },
    summary: 'All nodes, or those that the filters let through, without the settings of their protocols',
    query: nodeFilters,
    answers: { 200: { description: 'The nodes, by number', schema: nodeList } },
  },
  async (call) => {
    const rows = await call.db.selectFrom('node').select(listedRow.keyof().options).orderBy('id').execute();
    const others = await around(call);
    const all = rows.map((row) => describeRow(listedRow.parse(row), others));
    const data = all.filter(matcher(call.query));
    return {
      status: 200,
      body: { data, meta: { total: data.length, total_unfiltered: all.length, next_cursor: null } },
    };
  },
);

const status = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes/status',
    access: { module: 'nodes', level: 'read' },
    summary: 'What changes all the time about the nodes, for a page that asks every few seconds',
    answers: { 200: { description: 'Every node, by number', schema: nodeStatusList } },
  },
  async (call) => {
    const rows = await call.db.selectFrom('node').select(statusRow.keyof().options).orderBy('id').execute();
    const others = await around(call);
    const data = rows.map((row) => describeStatus(statusRow.parse(row), others));
    return { status: 200, body: { data, meta: { total: data.length, next_cursor: null } } };
  },
);

const one = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes/{id}',
    access: { module: 'nodes', level: 'read' },
    summary: 'Everything about one node. What is secret is hidden',
    params: nodeId,
    answers: { 200: { description: 'The node', schema: singleNode } },
  },
  async (call) => {
    const { id } = call.params;
    const row = await call.db
      .selectFrom('node')
      .select(wholeRow.keyof().options)
      .where('id', '=', String(id))
      .executeTakeFirst();
    if (!row) throw new ProblemError('not_found');
    return { status: 200, body: { data: describeNode(wholeRow.parse(row), await around(call, id)) } };
  },
);

const connectivity = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes/{id}/connectivity',
    access: { module: 'probes', level: 'read' },
    summary: 'How a node reached the carriers in China in the last 24 hours',
    params: nodeId,
    answers: { 200: { description: 'The measurements of each carrier and target', schema: nodeConnectivity } },
  },
  async ({ params, db, services, log }) => ({
    status: 200,
    body: {
      data: await connectivityOf(db, {
        node: params.id,
        at: services.clock.now(),
        zone: services.config.timeZone,
        log,
      }),
    },
  }),
);

/** The operator's nodes: reading them. */
export const nodes: Feature = { name: 'nodes', routes: [list, status, one, connectivity] };
