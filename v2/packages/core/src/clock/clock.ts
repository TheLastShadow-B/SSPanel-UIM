/** Where business code gets the time from. A program passes in the system's clock, a test passes in a fixed one. */
export interface Clock {
  now(): Date;
}

export interface FixedClock extends Clock {
  advance(milliseconds: number): void;
}

/** A clock that stands still until it is moved. */
export function fixedClock(start: Date): FixedClock {
  let time = start.getTime();
  return {
    now: () => new Date(time),
    advance(milliseconds) {
      time += milliseconds;
    },
  };
}
