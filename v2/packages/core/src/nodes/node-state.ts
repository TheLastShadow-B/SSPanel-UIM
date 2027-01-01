import type { CarrierState } from '../probes/line-state.ts';

/**
 * Whether a node is alive, by the time since it last asked for its customers. It does so once a minute, so one that is
 * late has missed it twice and was due a third time.
 */
export type NodeState = 'never' | 'online' | 'late' | 'offline';

const lateAfterSeconds = 3 * 60;
/** Customers see the node as offline from here on too. */
const offlineAfterSeconds = 10 * 60;

/** Both are seconds since 1970, and the check-in is 0 when there was none. */
export function nodeState(lastCheckIn: number, now: number): NodeState {
  if (lastCheckIn === 0) return 'never';
  const silentFor = now - lastCheckIn;
  if (silentFor < lateAfterSeconds) return 'online';
  return silentFor < offlineAfterSeconds ? 'late' : 'offline';
}

export type NodeProblem = 'offline' | 'late' | 'out_of_traffic' | 'carrier_down' | 'carrier_slow' | 'not_measured';

export interface NodeCondition {
  readonly visible: boolean;
  readonly state: NodeState;
  readonly usedBytes: bigint;
  /** 0 is no limit. */
  readonly limitBytes: bigint;
  readonly carriers: readonly CarrierState[];
  /** It is set up to measure something, and there is no round that still counts. */
  readonly isUnmeasured: boolean;
}

/**
 * The worst thing about a node that needs somebody. A hidden node needs nobody, and neither does one that never checked
 * in: it is still being set up.
 */
export function nodeProblem(node: NodeCondition): NodeProblem | undefined {
  const { visible, state, usedBytes, limitBytes, carriers, isUnmeasured } = node;
  if (!visible || state === 'never') return undefined;
  if (state !== 'online') return state;
  // with nothing left it gets no customers any more
  if (limitBytes > 0n && usedBytes >= limitBytes) return 'out_of_traffic';
  if (carriers.includes('down')) return 'carrier_down';
  if (carriers.includes('slow')) return 'carrier_slow';
  return isUnmeasured ? 'not_measured' : undefined;
}
