import {
  nodeConnectivity,
  nodeFilters,
  nodeId,
  nodeList,
  nodeStatusList,
  noQuestions,
  singleNode,
} from '@panel/contract';
import { ProblemError } from '../../errors/problem.ts';
import { turns } from '../../load/turns.ts';
import type { Feature } from '../../routing/feature.ts';
import { defineRoute } from '../../routing/route.ts';
import { connectivityOf } from './connectivity.ts';
import { matcher } from './filters.ts';
import { around, readNodes } from './reading.ts';
import { describeNode, wholeRow } from './row.ts';

/** A day of one node is 1440 rounds to read and to work through, so only two are in hand at the same time. */
const takeTurn = turns(2, { patienceMs: 10_000 });

const list = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes',
    access: { module: 'nodes', level: 'read' },
    summary: 'All nodes, or those that the filters let through, without the settings of their protocols',
    query: nodeFilters,
    answers: { 200: { description: 'The nodes, by number', schema: nodeList } },
  },
  async ({ services, query }) => {
    const all = (await readNodes(services)).listed;
    const data = all.filter(matcher(query));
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
    query: noQuestions,
    answers: { 200: { description: 'Every node, by number', schema: nodeStatusList } },
  },
  async ({ services }) => {
    const data = (await readNodes(services)).statuses;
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
    query: noQuestions,
    answers: { 200: { description: 'The node', schema: singleNode } },
  },
  async ({ params: { id }, db, services, log }) => {
    const row = await db
      .selectFrom('node')
      .select(wholeRow.keyof().options)
      .where('id', '=', String(id))
      .executeTakeFirst();
    if (!row) throw new ProblemError('not_found');
    return { status: 200, body: { data: describeNode(wholeRow.parse(row), await around(services, db, log, id)) } };
  },
);

const connectivity = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/nodes/{id}/connectivity',
    access: { module: 'probes', level: 'read' },
    summary: 'How a node reached the carriers in China in the last 24 hours',
    params: nodeId,
    query: noQuestions,
    answers: { 200: { description: 'The measurements of each carrier and target', schema: nodeConnectivity } },
  },
  async ({ params, db, services, log }) => ({
    status: 200,
    body: {
      data: await takeTurn(() =>
        connectivityOf(db, { node: params.id, at: services.clock.now(), zone: services.config.timeZone, log }),
      ),
    },
  }),
);

/** The operator's nodes: reading them. */
export const nodes: Feature = { name: 'nodes', routes: [list, status, one, connectivity] };
