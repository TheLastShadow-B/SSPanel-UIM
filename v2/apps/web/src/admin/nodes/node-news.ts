import type { Wording } from '../wording/index.ts';
import type { Node } from './condition.ts';
import type { NodeNews } from './nodes-now.ts';

/** So many are named. The names of more would be listened to for longer than they matter. */
const mostNamed = 3;

/**
 * Says which nodes went offline and which are back. One that is open is always named: somebody is looking at it. That one
 * was hidden is said only of that one. Then it says that many of them stopped together. It is empty when nothing of that
 * happened.
 */
export function newsText(
  { offline, back, hidden, outage }: NodeNews,
  openId: string | null,
  { news: words, outage: together }: Pick<Wording['nodes'], 'news' | 'outage'>,
  /** How long ago a moment was. */
  ago: (time: number) => string,
): string {
  const who = (nodes: readonly Node[]): string => {
    if (nodes.length <= mostNamed) return words.named(nodes.map(({ label }) => label));
    const open = nodes.find(({ id }) => String(id) === openId);
    return open ? words.severalWith(open.label, nodes.length) : words.several(nodes.length);
  };
  const openHidden = hidden.filter(({ id }) => String(id) === openId);
  return [
    offline.length > 0 && words.offline(who(offline)),
    back.length > 0 && words.back(who(back)),
    openHidden.length > 0 && words.hidden(who(openHidden)),
    outage && `${together.who(outage.count)} ${ago(Date.parse(outage.lastCheckIn))}${together.what}${together.why}`,
  ]
    .filter((text) => typeof text === 'string')
    .join('');
}
