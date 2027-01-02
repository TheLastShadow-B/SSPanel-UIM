// @vitest-environment happy-dom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/context.ts';
import { createQueries } from '../../api/queries.ts';
import { SessionContext } from '../../session/context.ts';
import { createSession } from '../../session/session.ts';
import type { NodeRow } from './answers.ts';
import { conditionOf } from './condition.ts';
import { WordingContext } from '../wording/index.ts';
import { zh } from '../wording/zh.ts';
import { useNodes } from './use-nodes.ts';

const second = 1000;
const minute = 60 * second;
const start = Date.parse('2026-03-01T12:00:00+08:00');

beforeEach(() => {
  vi.useFakeTimers({ now: start });
});
afterEach(() => {
  cleanup();
  look(true);
  vi.useRealTimers();
});

/** Somebody sees the page, or looks at something else. */
function look(isSeen: boolean): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: isSeen ? 'visible' : 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}
const pass = (milliseconds: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });

const answer = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers });
const failure = (status: number, retryAfter?: number): Response =>
  answer(
    status,
    { title: '', status, code: status === 401 ? 'not_signed_in' : `http_${status}`, request_id: null },
    retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) },
  );
const line = { state: 'ok', latency_ms: 40 } as const;

/** The page at the list, and a panel that answers as a test says. */
async function open() {
  /** When each node was last heard of, in milliseconds after the start. */
  const heard = new Map([
    [1, 0],
    [2, 0],
    [3, 0],
  ]);
  const names = new Map([[1, 'HK']]);
  const nodes = (): readonly NodeRow[] =>
    [...heard].map(([id, at]) => {
      const silence = Date.now() - start - at;
      const state = silence >= 10 * minute ? 'offline' : silence >= 3 * minute ? 'late' : 'online';
      return {
        id,
        name: names.get(id) ?? `Node ${id}`,
        visible: true,
        address: `${id}.example.com`,
        country: 'HK',
        protocol: 'vless',
        level: 0,
        group: 0,
        status: { state, last_check_in: new Date(start + at).toISOString(), users_online: 0 },
        traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
        carriers: { telecom: line, unicom: line, mobile: line },
        problem: state === 'online' ? null : state,
      };
    });
  /** What the panel answers instead. Null: no connection. */
  let instead: (path: string) => Response | null | undefined = () => undefined;
  let takes = 0;
  const asked: string[] = [];
  const account = { id: 1, name: 'A', email: 'a@example.com', operator: true, banned: false, banned_reason: null };
  const session = createSession({
    fetch: async (address) => {
      const path = typeof address === 'string' ? address.replace('/api/v1', '') : '';
      if (path === '/session') {
        return answer(200, { data: { account, ends_at: '2026-04-01T00:00:00Z', csrf_token: 'x' } });
      }
      asked.push(`${path.endsWith('/status') ? 'status' : 'list'} ${(Date.now() - start) / second}`);
      if (takes > 0) await new Promise((done) => setTimeout(done, takes));
      const given = instead(path);
      if (given === null) throw new TypeError('failed to fetch');
      const data = path.endsWith('/status')
        ? nodes().map(({ id, visible, status, traffic, carriers, problem }) => ({
            ...{ id, visible, status, carriers, problem },
            traffic: { used_bytes: traffic.used_bytes },
          }))
        : nodes();
      return given ?? answer(200, { data });
    },
    channel: { tell: () => undefined, listen: () => undefined },
    loadAnew: () => undefined,
    isAtWork: () => true,
  });
  await session.start();
  const client = createQueries();
  const wrapper = ({ children }: { readonly children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(SessionContext, { value: session }, createElement(ApiContext, { value: session.api }, children)),
    );
  return {
    session,
    heard,
    names,
    /** From now on. Without anything, the panel is well again. */
    answers: (given: typeof instead = () => undefined) => {
      instead = given;
    },
    takes: (milliseconds: number) => {
      takes = milliseconds;
    },
    show: () => {
      const hook = renderHook(useNodes, {
        wrapper: ({ children }: { readonly children: ReactNode }) =>
          createElement(WordingContext, { value: zh }, createElement(wrapper, null, children)),
      });
      return {
        error: () => hook.result.current.error,
        /** Each node with its name and the one thing that is said about it. */
        says: () =>
          (hook.result.current.data?.nodes ?? [])
            .toSorted((a, b) => a.id - b.id)
            .map((node) => `${node.label} ${conditionOf(node)}`),
      };
    },
    /** What was asked since the last look at it, and how many seconds after the start. */
    asked: () => asked.splice(0),
  };
}

/** Every node is heard of again, now. */
const checkIn = (heard: Map<number, number>): void => {
  for (const id of heard.keys()) heard.set(id, Date.now() - start);
};

describe('when the page asks', () => {
  it('asks 15 seconds after each answer, however long that took', async () => {
    const { takes, show, asked } = await open();
    takes(2 * second);
    show();
    await pass(37 * second);
    expect(asked()).toEqual(['list 0', 'status 17', 'status 34']);
  });

  it('asks 15 seconds after a failure, and keeps what it knew', async () => {
    const { answers, show, asked } = await open();
    const page = show();
    await pass(second);
    answers(() => failure(500));
    await pass(31 * second);
    expect(asked()).toEqual(['list 0', 'status 15', 'status 30']);
    expect(page.error()).toMatchObject({ status: 500 });
    expect(page.says()).toEqual(['HK online', 'Node 2 online', 'Node 3 online']);
    answers();
    await pass(15 * second);
    expect(page.error()).toBeNull();
  });

  it.each([
    [0, ['status 15', 'status 30', 'status 45', 'status 60']],
    [40, ['status 15', 'status 55']],
    [86_400, ['status 15', 'status 75']],
  ])('leaves a server alone that is busy and says %i seconds', async (retryAfter, times) => {
    const { answers, show, asked } = await open();
    show();
    await pass(second);
    answers(() => failure(503, retryAfter));
    await pass((retryAfter > 60 ? 80 : 60) * second);
    expect(asked()).toEqual(['list 0', ...times]);
  });

  it.each([
    [0, ['list 0', 'list 5', 'list 10', 'list 15']],
    [7, ['list 0', 'list 7', 'list 14']],
    [86_400, ['list 0']],
  ])('asks again until it has a list at all, when a busy server says %i seconds', async (retryAfter, times) => {
    const { answers, show, asked } = await open();
    answers(() => failure(503, retryAfter));
    const page = show();
    await pass(19 * second);
    expect(asked()).toEqual(times);
    answers();
    await pass(minute - 18 * second);
    expect(page.says()).toHaveLength(3);
  });

  it('asks three times for the first list, and then no more by itself', async () => {
    const { answers, show, asked } = await open();
    answers(() => null);
    const page = show();
    await pass(10 * minute);
    expect(asked()).toEqual(['list 0', 'list 1', 'list 3']);
    expect(page.error()).toMatchObject({ status: 0 });
  });

  it('asks nothing while nobody sees the page, and at once when somebody comes back', async () => {
    const { show, asked } = await open();
    show();
    await pass(10 * second);
    act(() => {
      look(false);
    });
    await pass(10 * minute);
    expect(asked()).toEqual(['list 0']);
    act(() => {
      look(true);
    });
    await pass(second);
    expect(asked()).toEqual(['status 610', 'list 610']);
  });

  it('does not ask a busy server when somebody comes back too early', async () => {
    const { answers, show, asked } = await open();
    show();
    await pass(second);
    answers(() => failure(503, 86_400));
    await pass(15 * second);
    for (const isSeen of [false, true]) {
      await pass(20 * second);
      act(() => {
        look(isSeen);
      });
    }
    await pass(18 * second);
    expect(asked()).toEqual(['list 0', 'status 15']);
    act(() => {
      look(false);
    });
    await pass(10 * second);
    act(() => {
      look(true);
    });
    await pass(second);
    expect(asked()).toEqual(['status 84']);
  });

  it('asks nothing after the session has ended, and goes on when somebody has signed in', async () => {
    const { session, answers, show, asked } = await open();
    const page = show();
    await pass(second);
    answers(() => failure(401));
    await pass(15 * second);
    expect(asked()).toEqual(['list 0', 'status 15']);
    // they close the window that asks for the password
    act(() => {
      session.request.answer(false);
    });
    await pass(10 * minute);
    act(() => {
      look(false);
      look(true);
    });
    await pass(second);
    expect(asked()).toEqual([]);
    expect(page.error()).toMatchObject({ status: 401 });
    expect(page.says()).toHaveLength(3);
    answers();
    await act(() => session.tryAgain());
    await pass(second);
    expect(asked()[0]).toMatch(/^status/);
    expect(page.error()).toBeNull();
  });
});

describe('what the page knows', () => {
  it('has the state of the nodes also when their list cannot be read', async () => {
    const { heard, names, answers, show, asked } = await open();
    const page = show();
    await pass(4 * minute + 50 * second);
    checkIn(heard);
    heard.set(2, -10 * minute);
    names.set(1, 'HK 01');
    asked();
    answers((path) => (path.endsWith('/status') ? undefined : failure(500)));
    await pass(20 * second);
    expect(asked()).toEqual(['status 300', 'list 300']);
    expect(page.error()).toBeNull();
    expect(page.says()).toEqual(['HK online', 'Node 2 offline', 'Node 3 online']);
    // the list is asked for again with the next question
    answers();
    await pass(15 * second);
    expect(asked()).toEqual(['status 315', 'list 315']);
    expect(page.says()[0]).toBe('HK 01 online');
  });

  it('waits for the nodes after the panel was away, also when it is busy at first', async () => {
    const { answers, show } = await open();
    const page = show();
    await pass(second);
    answers(() => null);
    await pass(11 * minute);
    answers(() => failure(503, 60));
    await pass(20 * second);
    answers();
    await pass(minute);
    expect(page.says()).toEqual(['HK awaited', 'Node 2 awaited', 'Node 3 awaited']);
    await pass(2 * minute);
    expect(page.says()).toEqual(['HK offline', 'Node 2 offline', 'Node 3 offline']);
  });

  it('does not take a busy panel for one that was away', async () => {
    const { heard, answers, show } = await open();
    const page = show();
    await pass(2 * minute + 50 * second);
    checkIn(heard);
    heard.set(2, 0);
    answers(() => failure(503, 5));
    await pass(20 * second);
    answers();
    await pass(15 * second);
    expect(page.says()).toEqual(['HK online', 'Node 2 late', 'Node 3 online']);
  });

  it.each([
    ['four minutes', 4 * minute, 'late'],
    ['an hour', 60 * minute, 'offline'],
  ])('tells somebody who comes back after %s how things are, though the last question had failed', async (...given) => {
    const [, away, state] = given;
    const { heard, answers, show } = await open();
    const page = show();
    await pass(second);
    answers(() => null);
    await pass(15 * second);
    act(() => {
      look(false);
    });
    await pass(30 * second);
    checkIn(heard);
    await pass(away - 30 * second);
    answers();
    act(() => {
      look(true);
    });
    await pass(second);
    expect(page.says()).toEqual([`HK ${state}`, `Node 2 ${state}`, `Node 3 ${state}`]);
  });
});
