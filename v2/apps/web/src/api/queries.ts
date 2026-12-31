import { QueryClient } from '@tanstack/react-query';
import { ApiProblem } from './problem.ts';

/** Whether asking the same again can help. A refusal stays a refusal. */
function worthAnotherTry(attempts: number, error: Error): boolean {
  if (!(error instanceof ApiProblem) || attempts >= 2) return false;
  return error.status === 0 || error.status === 429 || error.status >= 500;
}

const pause = (attempts: number, error: Error): number => {
  const asked = error instanceof ApiProblem ? error.retryAfterSeconds : null;
  return Math.min((asked ?? 2 ** attempts) * 1000, 30_000);
};

/** Loading, refreshing and keeping data. A change is never repeated by itself, only a request that reads. */
export const createQueries = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: worthAnotherTry, retryDelay: pause, staleTime: 10_000 },
      mutations: { retry: false },
    },
  });
