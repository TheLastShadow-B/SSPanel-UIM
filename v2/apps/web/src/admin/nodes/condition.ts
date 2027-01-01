import { carrierNames, type CarrierName, type NodeProblem, type NodeRow, type NodeState } from './answers.ts';

/** A node as the page knows it. */
export interface Node extends NodeRow {
  /** Its name, and something to tell it by when it has none or shares it with another node. */
  readonly label: string;
  /** It is silent because the panel was away, and has a moment to check in again. See `nodes-now.ts`. */
  readonly isAwaited: boolean;
  /** It is no longer there, and its row stays for as long as somebody is at the list. */
  readonly isGone: boolean;
}

/** The one thing that is said about a node. */
export type Condition = NodeProblem | NodeState | 'awaited' | 'hidden' | 'gone';
type Problem = NodeProblem | 'never';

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

export const hasProblem = (node: Node): boolean => problems.includes(conditionOf(node));

/** How much a node needs somebody: 0 is the worst. All that need nobody are the same, but the hidden ones come last. */
export const rankOf = (node: Node): number => {
  const condition = conditionOf(node);
  if (condition === 'hidden') return problems.length + 1;
  const place = problems.indexOf(condition);
  return place < 0 ? problems.length : place;
};

/** What the filter for the state finds a node by. One that is hidden or waited for has no state that counts. */
export function statesOf(node: Node): readonly string[] {
  if (node.isGone || !node.visible || node.isAwaited) return [];
  return hasProblem(node) ? [node.status.state, 'problem'] : [node.status.state];
}

/** The carriers that the problem of a node is about. */
export const carriersWith = (node: Node, state: 'down' | 'slow'): readonly CarrierName[] =>
  carrierNames.filter((name) => node.carriers[name].state === state);

/** How many nodes there are of each kind that the line above the list names. */
export function countOf(nodes: readonly Node[]): Readonly<Record<'online' | 'problem' | 'offline' | 'hidden', number>> {
  const having = (state: string): number => nodes.filter((node) => statesOf(node).includes(state)).length;
  return {
    online: having('online'),
    problem: having('problem'),
    offline: having('offline'),
    hidden: nodes.filter((node) => !node.visible).length,
  };
}
