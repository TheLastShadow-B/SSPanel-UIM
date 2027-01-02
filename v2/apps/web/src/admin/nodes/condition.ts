import { carrierNames, type CarrierName, type NodeProblem, type NodeRow, type NodeState } from './answers.ts';

/** A node as the page knows it. */
export interface Node extends NodeRow {
  /** Its name, and something to tell it by when it has none or shares it with another node. */
  readonly label: string;
  /** It is silent because the panel was away, and has a moment to check in again. See `nodes-now.ts`. */
  readonly isAwaited: boolean;
  /** Whether it was offline when that was last certain. Null: this page has never known. */
  readonly wasOffline: boolean | null;
  /** It is no longer there, and its row stays for as long as somebody is at the list. */
  readonly isGone: boolean;
}

/** The one thing that is said about a node. */
export type Condition = NodeProblem | NodeState | 'awaited' | 'hidden' | 'gone';
type Problem = NodeProblem | 'never';

/** Nothing has been heard of it for a while: for three minutes, or for ten. */
export const isSilent = ({ state }: NodeRow['status']): boolean => state === 'late' || state === 'offline';

/** A hidden node cannot check in, so its state says nothing about it. */
export function conditionOf(node: Node): Condition {
  if (node.isGone) return 'gone';
  if (!node.visible) return 'hidden';
  if (node.isAwaited) return 'awaited';
  return node.problem ?? node.status.state;
}

/**
 * What needs somebody, the worst first. The API gives no problem for a node that has never checked in. Here it has one
 * when customers can see it: they find a node that does not work, and somebody has to finish setting it up.
 */
const problems: readonly Condition[] = [
  'offline',
  'never',
  'late',
  'out_of_traffic',
  'carrier_down',
  'carrier_slow',
  'not_measured',
] satisfies readonly Problem[];

/** How much a node needs somebody: 0 is the worst. All that need nobody are the same, but the hidden ones come last. */
export const rankOf = (node: Node): number => {
  const condition = conditionOf(node);
  if (condition === 'hidden') return problems.length + 1;
  const place = problems.indexOf(condition);
  return place < 0 ? problems.length : place;
};

/** The kinds of nodes, in the order of the numbers above the list. Each node is of one, so together they are all nodes. */
export const kinds = ['offline', 'problem', 'fine', 'hidden', 'awaited'] as const;
export type Kind = (typeof kinds)[number];

/** A row whose node is gone is of none. */
export function kindOf(node: Node): Kind | null {
  const condition = conditionOf(node);
  if (condition === 'gone') return null;
  if (condition === 'online') return 'fine';
  return condition === 'offline' || condition === 'hidden' || condition === 'awaited' ? condition : 'problem';
}

/** The carriers that the problem of a node is about. */
export const carriersWith = (node: Node, state: 'down' | 'slow'): readonly CarrierName[] =>
  carrierNames.filter((name) => node.carriers[name].state === state);

/** How many nodes there are of each kind. */
export function countOf(nodes: readonly Node[]): Readonly<Record<Kind, number>> {
  const counts = { offline: 0, problem: 0, fine: 0, hidden: 0, awaited: 0 };
  for (const kind of nodes.map(kindOf)) if (kind) counts[kind]++;
  return counts;
}
