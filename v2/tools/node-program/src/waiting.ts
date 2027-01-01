import { existsSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { inFolder } from './environment.ts';
import { allExchanges, type Exchange } from './front.ts';
import { nodes } from './nodes.ts';

/** Why the run cannot go on. */
export class Stopped extends Error {
  override readonly name = 'Stopped';
}

/** Waits until something is there, and ends the run when it does not come, or when XrayR is no more. */
export async function until<T>(
  what: string,
  seconds: number,
  look: () => T | undefined | Promise<T | undefined>,
  missing: () => string = () => '',
): Promise<T> {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const found = await look();
    if (found !== undefined) return found;
    if (existsSync(inFolder('nodes', 'ended'))) throw new Stopped(`XrayR has ended, while waiting until ${what}`);
    if (Date.now() > end) throw new Stopped(`waited ${seconds} seconds in vain until ${what} ${missing()}`.trim());
    await wait(50);
  }
}

const isOk = ({ status }: Exchange): boolean => status === 200 || status === 304;

/** When a node was through with its questions of a cycle that began after this moment: its settings, then its customers. */
function askedAt(node: number, since: number): number | undefined {
  const own = allExchanges().filter((one) => one.node === node && one.at >= since && isOk(one));
  const info = own.find(({ what }) => what === 'GET nodes/info');
  return info && own.find(({ what, at }) => what === 'GET users' && at >= info.done)?.done;
}

/** The last moment of `look` over all nodes, or nothing while one of them is missing. */
function ofAll(look: (node: number) => number | undefined): number | undefined {
  const all = nodes.map(({ id }) => look(id));
  return all.every((at) => at !== undefined) ? Math.max(...all) : undefined;
}

/**
 * Waits until every node has asked for everything once more, and has done what it learnt. Returns how long it took them
 * to ask. They ask for the rules last, without saying which node it is, and then open their ports and let people in.
 */
export async function untilAllAsked(since: number, seconds = 20): Promise<number> {
  const at = await until('every node asked for its settings and customers', seconds, () =>
    ofAll((node) => askedAt(node, since)),
  );
  await wait(700);
  return at - since;
}
