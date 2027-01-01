import { health as answer } from '@panel/contract';
import type { Feature } from '../../routing/feature.ts';
import { defineRoute } from '../../routing/route.ts';

/** Something that the panel depends on. `ping` rejects when it does not answer. */
interface Probe {
  ping(): Promise<unknown>;
}

const patienceMs = 2000;

/** Whether something answers in time. Why it does not is no concern of the public. */
async function answers(probe: Probe): Promise<boolean> {
  const { promise: late, resolve } = Promise.withResolvers<boolean>();
  const timer = setTimeout(resolve, patienceMs, false);
  try {
    return await Promise.race([probe.ping().then(() => true), late]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const read = defineRoute(
  {
    method: 'get',
    path: '/api/v1/health',
    access: 'public',
    summary: 'Whether the panel is up, and whether its database and Redis answer',
    answers: { 200: { description: 'The panel is up', schema: answer } },
  },
  async ({ services }) => {
    // a question that nobody waits for any more should not keep one of the few connections busy
    const asked: Probe = { ping: () => services.database.ping(patienceMs) };
    const [database, redis] = await Promise.all([answers(asked), answers(services.redis)]);
    return { status: 200, body: { data: { up: true, database, redis } } };
  },
);

export const health: Feature = { name: 'health', routes: [read] };
