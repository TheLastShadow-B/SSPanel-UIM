import { QueryClient } from '@tanstack/react-query';
import { ApiProblem } from './problem.ts';

/** Who loads a page does not wait longer than this for it by themselves; they can press "try again". */
const longestPauseMs = 30_000;

/**
 * For how long the server wants to be left alone, in milliseconds, or null when it does not say. A number that is too
 * small would be a flood of questions, and one that is too large would leave the page with old values for hours.
 */
export const waitFor = (error: unknown): number | null =>
  error instanceof ApiProblem && error.retryAfterSeconds !== null
    ? Math.min(Math.max(error.retryAfterSeconds, 5), 60) * 1000
    : null;

/** When to ask the same again. */
export const pause = (attempts: number, error: Error): number => waitFor(error) ?? 2 ** attempts * 1000;

/** Whether asking the same again can help. A refusal stays a refusal. */
export function worthAnotherTry(attempts: number, error: Error): boolean {
  if (!(error instanceof ApiProblem) || attempts >= 2 || pause(attempts, error) > longestPauseMs) return false;
  return error.status === 0 || error.status === 429 || error.status >= 500;
}

/** Loading, refreshing and keeping data. A change is never repeated by itself, only a request that reads. */
export const createQueries = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: worthAnotherTry, retryDelay: pause, staleTime: 10_000 },
      mutations: { retry: false },
    },
  });
