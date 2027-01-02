/** How a node measures one address. */
export const probing = { attempts: 10, timeoutMs: 2000 } as const;
const pauseMs = 200;
/** So many targets are measured at once. */
const together = 6;
/** What a round takes besides measuring. */
const spareSeconds = 15;

/**
 * How often to measure: as many whole minutes as a round can take when nothing answers. The program on the node works
 * out the same number by itself, so the two have to change together.
 */
export function secondsBetweenRounds(targets: number): number {
  const each = Math.ceil((probing.attempts * probing.timeoutMs + (probing.attempts - 1) * pauseMs) / 1000);
  const measuring = Math.ceil(targets / together) * each;
  return Math.max(1, Math.ceil((measuring + spareSeconds) / 60)) * 60;
}
