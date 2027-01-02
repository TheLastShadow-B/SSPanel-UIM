import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useState } from 'react';
import { useAskedAgain } from '../../../api/ask-again.ts';
import { useApi } from '../../../api/context.ts';
import { serverClock } from '../../../api/server-clock.ts';
import { carrierNames } from '../answers.ts';
import type { Node } from '../condition.ts';
import { readConnectivity, readWhole, type Connectivity, type WholeNode } from './answers.ts';

/** An answer, and when it came by the clock of the panel. */
export interface Known<T> {
  readonly value: T;
  readonly at: number;
}
export type Question<T> = UseQueryResult<Known<T>>;

/**
 * From one answer to the next question. What changes all the time comes with the list, every 15 seconds. This is for
 * the rest, and the nodes measure once a minute.
 */
export const everyMinute = 60_000;

/** Who goes through the nodes with a key does not stay this long at one. */
const passingBy = 300;

async function known<T>(answer: Promise<T>): Promise<Known<T>> {
  const value = await answer;
  return { value, at: serverClock.now() };
}

/** Everything about this node. What was known of one is forgotten when another is opened: it would be old by then. */
export function useWhole(id: number | undefined): Question<WholeNode> {
  const api = useApi();
  return useAskedAgain({
    key: ['node', id],
    every: everyMinute,
    isWanted: id !== undefined,
    keepFor: 0,
    isPrompted: true,
    ask: (signal) => known(api.get(`/admin/nodes/${String(id)}`, readWhole, { signal })),
  });
}

/** Whether this has been the same for a moment. */
function useStays(value: unknown): boolean {
  const [stayed, setStayed] = useState<unknown>();
  useEffect(() => {
    const timer = setTimeout(() => {
      setStayed(value);
    }, passingBy);
    return () => {
      clearTimeout(timer);
    };
  }, [value]);
  return stayed === value;
}

/**
 * The last 24 hours of this node. They are a lot of work for the panel, so they are not asked for while somebody only
 * passes by. When the list has another state for a carrier they are asked for at once: they know since when it is so.
 */
export function useConnectivity(node: Node | undefined, isNeeded: boolean): Question<Connectivity> {
  const api = useApi();
  const id = node?.id;
  const isWanted = useStays(id) && id !== undefined && isNeeded;
  const question = useAskedAgain({
    key: ['node', id, 'connectivity'],
    every: everyMinute,
    isWanted,
    keepFor: 0,
    isPrompted: true,
    ask: (signal) => known(api.get(`/admin/nodes/${String(id)}/connectivity`, readConnectivity, { signal })),
  });
  const states = node && carrierNames.map((name) => node.carriers[name].state).join();
  const askAgain = useEffectEvent(() => {
    if (isWanted && question.data) void question.refetch();
  });
  useEffect(() => {
    askAgain();
  }, [states]);
  return question;
}
