import { useQuery, useQueryClient, type Query, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { useSession } from '../session/context.ts';
import { ApiProblem, failedWith } from './problem.ts';
import { pause, waitFor, worthAnotherTry } from './queries.ts';

export const isSignedOut = (error: unknown): boolean => failedWith(error, 'not_signed_in');
/** The server is there and asks for a moment. That is no fault. */
export const isBusy = (error: unknown): boolean =>
  error instanceof ApiProblem && error.status === 503 && error.retryAfterSeconds !== null;

/** Whether somebody who comes back to the page sees it refreshed at once. */
function atOnce<T>({ state }: Query<T>): 'always' | false {
  return isSignedOut(state.error) || Date.now() < state.errorUpdatedAt + (waitFor(state.error) ?? 0) ? false : 'always';
}

/**
 * Something that changes while somebody looks at it. It is asked for again so long after each answer while the page can
 * be seen, and at once when somebody comes back to it. What was known stays when that fails.
 */
export function useAskedAgain<T>({
  key,
  every,
  ask,
  isWanted = true,
  keepFor,
}: {
  readonly key: readonly unknown[];
  /** From one answer to the next question, in milliseconds, so that a slow server never has two of them. */
  readonly every: number;
  readonly ask: (signal: AbortSignal) => Promise<T>;
  readonly isWanted?: boolean;
  /** How long an answer is kept that no page shows any more, in milliseconds. Without it, for some minutes. */
  readonly keepFor?: number;
}): UseQueryResult<T> {
  const client = useQueryClient();
  const { subscribe, state } = useSession();
  const query = useQuery<T>({
    queryKey: key,
    queryFn: ({ signal }) => ask(signal),
    enabled: isWanted,
    staleTime: 0,
    ...(keepFor !== undefined && { gcTime: keepFor }),
    // the browser can be wrong about having no connection, and only a question finds out
    networkMode: 'always',
    // with something to show, the next question is the next try
    retry: (attempts, error) =>
      client.getQueryData(key) === undefined && (isBusy(error) || worthAnotherTry(attempts, error)),
    retryDelay: pause,
    refetchInterval: ({ state: { data, error } }) =>
      data === undefined || isSignedOut(error) ? false : Math.max(every, waitFor(error) ?? 0),
    refetchOnWindowFocus: atOnce,
    refetchOnReconnect: atOnce,
  });

  // somebody who did not want to sign in again has done it after all, in another tab or for another question
  const goOn = useEffectEvent(() => {
    if (isWanted && isSignedOut(query.error) && state().kind === 'somebody') void query.refetch();
  });
  useEffect(
    () =>
      subscribe(() => {
        goOn();
      }),
    [subscribe],
  );
  return query;
}
