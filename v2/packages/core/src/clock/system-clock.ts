import type { Clock } from './clock.ts';

/** The only place in business code that reads the system's time. `panel check clock` enforces it. */
export const systemClock: Clock = { now: () => new Date() };
