import { roundTo } from '../round/round.ts';
import { lineState, type LineState } from './line-state.ts';
import type { ProbeColour } from './probe-status.ts';

/** What a round said about a carrier or a target. */
export interface Reading {
  readonly status: ProbeColour;
  readonly success: number;
  readonly attempts: number;
  /** How long it stands for: the time until the next round was due. */
  readonly seconds: number;
}

/** One round of a node, in the order in which they came. Without a reading when it did not measure this. */
export interface TimedReading {
  /** Seconds since 1970. */
  readonly measuredAt: number;
  readonly reading: Reading | undefined;
}

export interface Cell {
  readonly state: LineState;
  readonly success: number;
  readonly attempts: number;
  /** How much of its time was measured. */
  readonly coveragePercent: number;
}

export interface History {
  readonly cells: readonly Cell[];
  /** In how many of the rounds at least one connection worked. Undefined when there was no round. */
  readonly availabilityPercent: number | undefined;
  readonly coveragePercent: number;
}

/** The time in which a carrier was down or slow without a break. */
export interface Trouble {
  readonly state: 'down' | 'slow';
  /** Seconds since 1970. */
  readonly from: number;
  /** Undefined while it goes on. Where nobody knows the end, this is the last round that still said it. */
  readonly to: number | undefined;
  /** Whether it was measured right after it. Otherwise it can have gone on for any time. */
  readonly isEndKnown: boolean;
}

export const cellSeconds = 15 * 60;
const cells = 96;
const minute = 60;

/** So much of a cell has to be measured before it is called good. */
const enoughPercent = 80;

/** Where the last 24 hours begin: with a whole quarter of an hour, so that the last cell is the one we are in. */
export const historyStart = (now: number): number => (Math.floor(now / cellSeconds) - (cells - 1)) * cellSeconds;

const minuteOf = (seconds: number): number => Math.floor(seconds / minute) * minute;

/** The clock of a node can be a little ahead, and its newest round then belongs to a minute that has not begun here. */
const upTo = (rounds: readonly TimedReading[], now: number): number => Math.max(now, rounds.at(-1)?.measuredAt ?? now);

interface Stretch {
  readonly round: TimedReading;
  readonly from: number;
  readonly until: number;
  readonly reading: Reading;
}

/**
 * The time that each round stands for. It ends where the next one begins, even if that came early, so that no minute
 * counts twice.
 */
function stretches(rounds: readonly TimedReading[], now: number): Stretch[] {
  const end = minuteOf(upTo(rounds, now)) + minute;
  return rounds.flatMap((round, index) => {
    const { measuredAt, reading } = round;
    if (!reading || reading.attempts === 0) return [];
    const from = minuteOf(measuredAt);
    const next = rounds[index + 1];
    const until = Math.min(from + reading.seconds, next ? minuteOf(next.measuredAt) : end);
    return [{ round, from, until, reading }];
  });
}

/** The worst that was confirmed in this time counts. It is only good when nearly all of it was measured and good. */
function colourOf(colours: readonly ProbeColour[], coveragePercent: number): ProbeColour {
  if (colours.includes('red')) return 'red';
  if (colours.includes('yellow')) return 'yellow';
  return coveragePercent >= enoughPercent && !colours.includes('gray') && colours.length > 0 ? 'green' : 'gray';
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * The last 24 hours in 96 cells. `rounds` are those from `historyStart(now)` to `lastMoment(now)`. The last cell is
 * not over yet, so it shows how things are now, unless something worse was confirmed in it already.
 */
export function historyOf(rounds: readonly TimedReading[], now: number, colourNow: ProbeColour): History {
  const start = historyStart(now);
  const end = Math.min(upTo(rounds, now), start + cells * cellSeconds);
  const all = stretches(rounds, now);
  const inCells = Array.from({ length: cells }, (): { readonly seconds: number; readonly reading: Reading }[] => []);
  let covered = 0;
  for (const { from, until, reading } of all) {
    // a round that takes longer than a minute can reach into the next cell, and then belongs to both
    for (let at = Math.floor((from - start) / cellSeconds); at < cells && start + at * cellSeconds < until; at++) {
      const begin = start + at * cellSeconds;
      const seconds = Math.min(until, begin + cellSeconds) - Math.max(from, begin);
      inCells[at]?.push({ seconds, reading });
      covered += seconds;
    }
  }
  const available = all.filter(({ reading }) => reading.success > 0).length;
  return {
    cells: inCells.map((parts, at): Cell => {
      const begin = start + at * cellSeconds;
      const minutes = Math.max(1, Math.ceil((Math.min(begin + cellSeconds, end) - begin) / minute));
      const measured = sum(parts.map(({ seconds }) => seconds)) / minute;
      const coveragePercent = Math.min(100, roundTo((measured / minutes) * 100, 0));
      const colours = parts.map(({ reading }) => reading.status);
      const colour = colourOf(colours, coveragePercent);
      const isOpen = at === cells - 1 && colour !== 'red' && colour !== 'yellow';
      return {
        state: lineState(isOpen ? colourNow : colour),
        success: sum(parts.map(({ reading }) => reading.success)),
        attempts: sum(parts.map(({ reading }) => reading.attempts)),
        coveragePercent,
      };
    }),
    availabilityPercent: all.length === 0 ? undefined : roundTo((available / all.length) * 100, 2),
    coveragePercent: Math.min(
      100,
      roundTo((covered / minute / Math.max(1, Math.ceil((end - start) / minute))) * 100, 1),
    ),
  };
}

/**
 * When it was down or slow, oldest first. Rounds that follow each other and say the same are one piece; where nothing
 * was measured in between, or something else was, there are two. `isFresh` says whether the last round still counts: a
 * piece that ends with it is then not over. Only a round that measured this right after a piece tells when that ended.
 */
export function troublesOf(rounds: readonly TimedReading[], now: number, isFresh: boolean): Trouble[] {
  const found: Trouble[] = [];
  const latest = rounds.at(-1);
  const all = stretches(rounds, now);
  for (const [index, { round, from, until, reading }] of all.entries()) {
    const state = lineState(reading.status);
    if (state !== 'down' && state !== 'slow') continue;
    const goesOn = isFresh && round === latest;
    const isEndKnown = !goesOn && all[index + 1]?.from === until;
    const to = goesOn ? undefined : isEndKnown ? until : from;
    const last = found.at(-1);
    const isOnePiece = last?.state === state && last.to === from;
    if (isOnePiece) found.pop();
    found.push({ state, from: isOnePiece ? last.from : from, to, isEndKnown });
  }
  return found;
}
