import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { isBusy, isSignedOut, useAskedAgain } from '../../api/ask-again.ts';
import type { ApiClient } from '../../api/client.ts';
import { useApi } from '../../api/context.ts';
import { ApiProblem } from '../../api/problem.ts';
import { serverClock } from '../../api/server-clock.ts';
import { useWording } from '../wording/index.ts';
import { readRows, readStatus, type NodeRow } from './answers.ts';
import { isListOutdated, nodesFrom, withStatus, type NodesNow } from './nodes-now.ts';

const key = ['nodes'];
/** When the panel was last away, by the clock of this computer. */
const awayKey = ['nodes-away'];
/** The next question comes after a minute at most. Who was not here for longer finds the nodes as they are. */
const awayCountsFor = 2 * 60_000;
/** From one answer to the next question. */
const between = 15_000;

/** The panel did not answer. The nodes could not reach it either. */
const isAway = (error: unknown): boolean =>
  error instanceof ApiProblem && (error.status === 0 || error.status >= 500) && !isBusy(error);

async function read(
  api: ApiClient,
  signal: AbortSignal,
  given: Pick<Parameters<typeof nodesFrom>[1], 'before' | 'wasAway' | 'unnamed'>,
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
async function ask(client: QueryClient, api: ApiClient, signal: AbortSignal, unnamed: string): Promise<NodesNow> {
  const awayAt = client.getQueryData<number>(awayKey);
  const wasAway = awayAt !== undefined && Date.now() - awayAt < awayCountsFor;
  try {
    const nodes = await read(api, signal, {
      ...{ before: client.getQueryData<NodesNow>(key), wasAway, unnamed },
    });
    client.removeQueries({ queryKey: awayKey, exact: true });
    return nodes;
  } catch (error) {
    if (isAway(error)) client.setQueryData(awayKey, Date.now());
    throw error;
  }
}

/** All nodes, and how they are. */
export function useNodes() {
  const api = useApi();
  const client = useQueryClient();
  const { unnamed } = useWording().nodes;
  return useAskedAgain({ key, every: between, ask: (signal) => ask(client, api, signal, unnamed) });
}
