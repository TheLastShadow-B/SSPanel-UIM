import { inSession } from '@panel/db/tools';
import { use } from './books.ts';
import type { Session } from './data.ts';
import { database } from './environment.ts';
import { nodes, type TestNode } from './nodes.ts';
import { points, type PointName, type Results } from './results.ts';
import { customerCalled, type Way } from './ways.ts';

// What the steps of the scenario have in common: where they write down what they see, and how they try something.

const started = Date.now();
/** Filled as the run goes on, so that what was seen is there even when it ends early. */
export const found: Results = { nodes: {}, points: {}, answers: {}, unsupported: {}, notes: [] };

export const say = (text: string): void => {
  console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)} s  ${text}`);
};
/** Writes down whether something holds: it does when there are no problems. */
export function point(name: PointName, problems: readonly string[], said: string): void {
  found.points[name] = { ok: problems.length === 0, said: problems.length === 0 ? said : problems.join('; ') };
  say(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${points[name]}: ${found.points[name].said.slice(0, 300)}`);
}
/** What went wrong with each node, from all steps. */
export const nodeProblems = new Map<number, string[]>(nodes.map(({ id }) => [id, []]));
export const blame = (node: TestNode, problem: string): void => void nodeProblems.get(node.id)?.push(problem);

export const sql = <T>(work: (session: Session) => Promise<T>): Promise<T> => inSession(database, work);
/** For those who should get through. */
export const quick = { up: 20_000, down: 60_000 };
/** How long somebody is waited for who should not get through. */
export const patience = 4000;

/** Tries every way, and returns those that did not do what they should. */
export async function tryAll(ways: readonly Way[], should: 'pass' | 'fail'): Promise<readonly string[]> {
  const order = should === 'pass' ? quick : { up: 100, down: 100, patience };
  const done = await Promise.all(ways.map(async (way) => [way, await use(way, order)] as const));
  return done
    .filter(([, { ok }]) => ok !== (should === 'pass'))
    .map(([{ customer, node, program }, { from }]) => {
      const what = should === 'pass' ? `got nothing${from && `, seen from ${from}`}` : 'got through';
      return `${customerCalled(customer)}, ${what} on ${node.name} with ${program}`;
    });
}

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
