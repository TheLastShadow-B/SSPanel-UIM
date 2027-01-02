/** What time it is for the panel. Every time in its answers goes by that, and the clock of a computer can be wrong. */
export interface ServerClock {
  /** In milliseconds since 1970. Before the first answer, and when none says the time, the computer has to do. */
  readonly now: () => number;
  /** An answer said what time it was for the panel. It was asked for and came at these times of the computer. */
  readonly hear: (date: string | null, askedAt: number, cameAt: number) => void;
}

export function createServerClock(): ServerClock {
  /** How far the panel is ahead of the computer. */
  let ahead = 0;
  return {
    now: () => Date.now() + ahead,
    hear(date, askedAt, cameAt) {
      const second = Date.parse(date ?? '');
      if (Number.isNaN(second)) return;
      // It was written somewhere between the question and the answer, and it leaves out the part of the second. What is
      // known already stays when it fits, so that the time does not jump with each answer, and a right computer counts.
      ahead = Math.min(Math.max(ahead, second - cameAt), second + 1000 - askedAt);
    },
  };
}

/** The one of this page. */
export const serverClock = createServerClock();
