import type { ProbeColour, ProbeState } from './probe-status.ts';

/**
 * How the way from a node to a carrier or to one of its targets is, in words. 'ok': every connection worked and was
 * quick enough. 'slow': some failed, or they took too long. 'down': none worked. 'unknown': nothing is known, which
 * says nothing about the carrier.
 */
export type LineState = 'ok' | 'slow' | 'down' | 'unknown';
/** 'not_tested': nobody wants to know, because the node measures nothing for this carrier. */
export type CarrierState = LineState | 'not_tested';

const words = { green: 'ok', yellow: 'slow', red: 'down', gray: 'unknown' } as const;
export const lineState = (colour: ProbeColour): LineState => words[colour];

/**
 * Whether a round still says how things are: until the third one after it should have come. Nodes measure less often
 * when their group has more targets, so `secondsBetween` is that of the node's own group.
 */
export const isFresh = (measuredAt: number, now: number, secondsBetween: number): boolean =>
  now - measuredAt <= 3 * secondsBetween;

/** What to go by now. As long as nothing is confirmed, that is what the round read itself. */
export const colourNow = ({ raw, status }: Pick<ProbeState, 'raw' | 'status'>): ProbeColour =>
  status === 'gray' ? raw : status;
