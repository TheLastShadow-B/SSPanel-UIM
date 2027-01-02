import { faultList, faultQuestions } from '@panel/contract';
import type { Feature } from '../../routing/feature.ts';
import { defineRoute } from '../../routing/route.ts';
import { readFaults } from './reading.ts';

const list = defineRoute(
  {
    method: 'get',
    path: '/api/v1/admin/health/faults',
    access: { module: 'nodes', level: 'read' },
    summary: 'What is broken now, where, and since when; or what was broken before',
    query: faultQuestions,
    answers: { 200: { description: 'The faults, the newest first', schema: faultList } },
  },
  async ({ query, db, services, log }) => ({
    status: 200,
    body: await readFaults(db, query, { now: services.clock.now(), zone: services.config.timeZone, log }),
  }),
);

/** The faults of the nodes that the worker found: reading them. */
export const faults: Feature = { name: 'faults', routes: [list] };
