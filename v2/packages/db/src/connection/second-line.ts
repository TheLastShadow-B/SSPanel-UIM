import { AsyncLocalStorage } from 'node:async_hooks';

const second = new AsyncLocalStorage<true>();

/**
 * Does work that must not hold up anybody else. All work of this kind together uses at most half of the connections to
 * each server at a time. What is over that waits in a line of its own, and not in front of those who are not in it.
 *
 * It holds for everything that the work asks of the database, directly or through others, also after a wait. So nobody
 * who writes a feature has to think of it. Work that somebody outside waits for too must not begin in here.
 */
export const inSecondLine = <T>(work: () => T): T => second.run(true, work);

export const isInSecondLine = (): boolean => second.getStore() === true;
