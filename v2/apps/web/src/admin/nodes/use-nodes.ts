import { useQuery, useQueryClient, type Query, type QueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import type { ApiClient } from '../../api/client.ts';
import { useApi } from '../../api/context.ts';
import { ApiProblem, failedWith } from '../../api/problem.ts';
import { pause, waitFor, worthAnotherTry } from '../../api/queries.ts';
import { serverClock } from '../../api/server-clock.ts';
import { useSession } from '../../session/context.ts';
import { readRows, readStatus, type NodeRow } from './answers.ts';
import { isListOutdated, nodesFrom, withStatus, type NodesNow } from './nodes-now.ts';

const key = ['nodes'];
/** When the panel was last away, by the clock of this computer. */
const awayKey = ['nodes-away'];
/** The next question comes after a minute at most. Who was not here for longer finds the nodes as they are. */
const awayCountsFor = 2 * 60_000;
/** From one answer to the next question, so that a slow server never has two of them. */
const between = 15_000;

export const isSignedOut = (error: unknown): boolean => failedWith(error, 'not_signed_in');
/** The server is there and asks for a moment. That is no fault. */
export const isBusy = (error: unknown): boolean =>
  error instanceof ApiProblem && error.status === 503 && error.retryAfterSeconds !== null;
/** The panel did not answer. The nodes could not reach it either. */
const isAway = (error: unknown): boolean =>
  error instanceof ApiProblem && (error.status === 0 || error.status >= 500) && !isBusy(error);

const nextQuestion = ({ state }: Query<NodesNow>): number | false =>
  state.data === undefined || isSignedOut(state.error) ? false : Math.max(between, waitFor(state.error) ?? 0);

/** Whether somebody who comes back to the page sees it refreshed at once. */
const atOnce = ({ state }: Query<NodesNow>): 'always' | false =>
  isSignedOut(state.error) || Date.now() < state.errorUpdatedAt + (waitFor(state.error) ?? 0) ? false : 'always';

async function read(
  api: ApiClient,
  signal: AbortSignal,
  given: Pick<Parameters<typeof nodesFrom>[1], 'before' | 'wasAway'>,
) {
  const { before } = given;
  let known: readonly NodeRow[] | undefined;
  if (before) {
    const status = await api.get('/admin/nodes/status', readStatus, { signal });
    known = withStatus(before, status);
    const at = serverClock.now();
    if (!isListOutdated(before, status, at)) return nodesFrom(known, { ...given, at, listAt: before.listAt });
  }
  try {
    const rows = await api.get('/admin/nodes', readRows, { signal });
    const at = serverClock.now();
    return nodesFrom(rows, { ...given, at, listAt: at });
  } catch (error) {
    // what the nodes do is known all the same, and the list is asked for again the next time
    if (!before || !known || signal.aborted || isSignedOut(error)) throw error;
    return nodesFrom(known, { ...given, at: serverClock.now(), listAt: before.listAt });
  }
}

/** Reads what has changed, and remembers whether the panel was there: a busy answer may come before the next good one. */
async function ask(client: QueryClient, api: ApiClient, signal: AbortSignal): Promise<NodesNow> {
  const awayAt = client.getQueryData<number>(awayKey);
  const wasAway = awayAt !== undefined && Date.now() - awayAt < awayCountsFor;
  try {
    const nodes = await read(api, signal, { before: client.getQueryData<NodesNow>(key), wasAway });
    client.removeQueries({ queryKey: awayKey, exact: true });
    return nodes;
  } catch (error) {
    if (isAway(error)) client.setQueryData(awayKey, Date.now());
    throw error;
  }
}

/**
 * All nodes, and how they are. It asks again 15 seconds after each answer while somebody can see the page, and at once
 * when they come back to it. What was known stays when that fails.
 */
export function useNodes() {
  const api = useApi();
  const client = useQueryClient();
  const { subscribe, state } = useSession();
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => ask(client, api, signal),
    staleTime: 0,
    // the browser can be wrong about having no connection, and only a question finds out
    networkMode: 'always',
    // Each answer is a new one, also when it says the same as before: a list that is out of order waits for the next one.
    structuralSharing: false,
    // with something to show, the next question is the next try
    retry: (attempts, error) =>
      client.getQueryData(key) === undefined && (isBusy(error) || worthAnotherTry(attempts, error)),
    retryDelay: pause,
    refetchInterval: nextQuestion,
    refetchOnWindowFocus: atOnce,
    refetchOnReconnect: atOnce,
  });

  // somebody who did not want to sign in again has done it after all, in another tab or for another question
  const goOn = useEffectEvent(() => {
    if (isSignedOut(query.error) && state().kind === 'somebody') void query.refetch();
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
