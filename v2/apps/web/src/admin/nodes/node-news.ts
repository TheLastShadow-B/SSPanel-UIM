import type { Wording } from '../wording/index.ts';
import type { Node } from './condition.ts';
import type { NodeNews } from './nodes-now.ts';

/** So many are named. The names of more would be listened to for longer than they matter. */
const mostNamed = 3;

/**
 * Says which nodes went offline and which are back. One that is open is always named: somebody is looking at it. It is
 * empty when nothing of that happened.
 */
export function newsText({ offline, back }: NodeNews, openId: string | null, words: Wording['nodes']['news']): string {
  const who = (nodes: readonly Node[]): string => {
    if (nodes.length <= mostNamed) return words.named(nodes.map(({ label }) => label));
    const open = nodes.find(({ id }) => String(id) === openId);
    return open ? words.severalWith(open.label, nodes.length) : words.several(nodes.length);
  };
  return [offline.length > 0 && words.offline(who(offline)), back.length > 0 && words.back(who(back))]
    .filter((text) => text !== false)
    .join('');
}
