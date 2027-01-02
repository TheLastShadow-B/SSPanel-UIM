// @vitest-environment happy-dom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../../api/context.ts';
import { createQueries } from '../../../api/queries.ts';
import { SessionContext } from '../../../session/context.ts';
import { createSession } from '../../../session/session.ts';
import type { NodeRow } from '../answers.ts';
import { useTriesAgain } from '../beside.tsx';
import { nodesFrom } from '../nodes-now.ts';
import type { Asked } from './how-old.ts';
import { useConnectivity, useWhole } from './questions.ts';

const second = 1000;
const start = Date.parse('2026-03-01T12:00:00+08:00');

beforeEach(() => {
  vi.useFakeTimers({ now: start });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const pass = (milliseconds: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });

const fine = { state: 'ok', latency_ms: 40 } as const;
const down = { state: 'down', latency_ms: null } as const;

function nodeOf(id: number, unicom: NodeRow['carriers']['unicom'] = fine) {
  const row: NodeRow = {
    id,
    name: `HK ${id}`,
    visible: true,
    address: `${id}.example.com`,
    country: 'HK',
    protocol: 'vless',
    level: 0,
    group: 0,
    status: { state: 'online', last_check_in: '2026-03-01T12:00:00+08:00', users_online: 0 },
    traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
    carriers: { telecom: fine, unicom, mobile: fine },
    problem: null,
  };
  const [only] = nodesFrom([row], { before: undefined, wasAway: false, at: start, listAt: start }).nodes;
  if (!only) throw new Error('there is no node');
  return only;
}
const wholeOf = (id: number) => {
  const { id: itself, name, address, country, protocol, visible, level, group, ...rest } = nodeOf(id);
  const { status, traffic, carriers, problem } = rest;
  return {
    ...{ id: itself, name, address, country, protocol, visible, level, group, status, traffic, carriers, problem },
    country_source: 'set',
    protocol_number: 15,
    speed_limit_mbps: null,
    rate: { mode: 'fixed', value: 1, now: 1, dynamic: null },
    config: {},
    config_problem: 'empty',
    resolved: { ipv4: null, ipv6: null },
  };
};
const carrierDay = { ...fine, availability_percent: 100, coverage_percent: 100, cells: [], targets: [] };
const connectivity = {
  enabled: true,
  threshold_ms: 250,
  interval_seconds: 60,
  last_measured: '2026-03-01T12:00:00+08:00',
  from: '2026-02-28T12:00:00+08:00',
  to: '2026-03-01T12:00:00+08:00',
  cell_minutes: 15,
  carriers: { telecom: carrierDay, unicom: carrierDay, mobile: carrierDay },
  troubles: [],
};

const failure = (status: number, retryAfter?: number): Response =>
  new Response(
    JSON.stringify({
      ...{ title: '', status, request_id: null },
      code: status === 401 ? 'not_signed_in' : `http_${status}`,
    }),
    { status, headers: retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) } },
  );

/** A node that is open, and a panel that takes so long for each of them. */
async function open(takes: Readonly<Record<number, number>> = {}) {
  /** What was asked, and how many seconds after the start. */
  const asked: string[] = [];
  /** What the panel answers instead. Null: no connection. */
  let instead: () => Response | null | undefined = () => undefined;
  const session = createSession({
    fetch: async (address) => {
      const path = typeof address === 'string' ? address.replace('/api/v1/admin/nodes/', '') : '';
      if (path === '/api/v1/session') {
        const account = {
          id: 1,
          name: 'A',
          email: 'a@example.com',
          operator: true,
          banned: false,
          banned_reason: null,
        };
        const data = { account, ends_at: '2026-04-01T00:00:00Z', csrf_token: 'x' };
        return new Response(JSON.stringify({ data }), { status: 200 });
      }
      asked.push(`${path} ${(Date.now() - start) / second}`);
      const id = Number.parseInt(path, 10);
      await new Promise((done) => setTimeout(done, takes[id] ?? 50));
      const given = instead();
      if (given === null) throw new TypeError('failed to fetch');
      const data = path.endsWith('/connectivity') ? connectivity : wholeOf(id);
      return given ?? new Response(JSON.stringify({ data }), { status: 200 });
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
  /** What was shown for each node, each time when it was drawn. */
  const drawn: string[] = [];
  let shown: { readonly node: ReturnType<typeof nodeOf>; readonly list: Asked } = {
    node: nodeOf(1),
    list: { at: start, isAsking: false, error: null },
  };
  const hook = renderHook(
    ({ node, list }: typeof shown) => {
      const whole = useWhole(node.id);
      const day = useConnectivity(node, true);
      useTriesAgain(list, [whole, day]);
      drawn.push(`${node.id}: ${whole.data?.value.name ?? '-'}`);
      return { whole, day };
    },
    { wrapper, initialProps: shown },
  );
  const show = (more: Partial<typeof shown>): void => {
    shown = { ...shown, ...more };
    hook.rerender(shown);
  };
  return {
    session,
    drawn,
    show: (node: ReturnType<typeof nodeOf>) => {
      show({ node });
    },
    /** The list of all nodes has an answer, or none because of this. */
    listAnswers: async (error: unknown = null) => {
      show({ list: { ...shown.list, error, ...(error === null && { at: Date.now() }) } });
      await pass(0);
    },
    /** From now on. Without anything, the panel is well again. */
    answers: (given: typeof instead = () => undefined) => {
      instead = given;
    },
    /** Which of the two questions have an answer to show. */
    knows: () => Object.entries(hook.result.current).flatMap(([name, { data }]) => (data ? [name] : [])),
    asked: () => asked.splice(0),
  };
}

it('never shows a slow answer for the node before', async () => {
  const page = await open({ 1: 5 * second });
  await pass(second);
  page.show(nodeOf(2));
  await pass(10 * second);
  page.show(nodeOf(1));
  await pass(10 * second);
  expect(new Set(page.drawn)).toEqual(new Set(['1: -', '2: -', '2: HK 2', '1: HK 1']));
});

it('forgets what it knew of a node that is left', async () => {
  const page = await open();
  await pass(second);
  page.show(nodeOf(2));
  // they stay, and then the second question is asked
  for (let time = 0; time < 10 && page.knows().length < 2; time++) await pass(second);
  expect(page.knows()).toEqual(['whole', 'day']);
  // from now on nothing is answered
  page.answers(() => null);
  page.show(nodeOf(1));
  expect(page.knows()).toEqual([]);
  await pass(10 * second);
  expect(page.knows()).toEqual([]);
});

it('does not ask for the last 24 hours of nodes that somebody only passes by', async () => {
  const page = await open();
  for (const id of [2, 3, 4]) {
    await pass(200);
    page.show(nodeOf(id));
  }
  await pass(second);
  const days = page.asked().filter((line) => line.includes('connectivity'));
  expect(days.map((line) => line.split(' ')[0])).toEqual(['4/connectivity']);
});

it('asks for the last 24 hours once more when the state of a carrier is another one', async () => {
  const page = await open();
  await pass(10 * second);
  page.asked();
  page.show(nodeOf(1));
  await pass(second);
  expect(page.asked()).toEqual([]);
  page.show(nodeOf(1, down));
  await pass(second);
  expect(page.asked()).toEqual(['1/connectivity 11']);
});

describe('what has failed', () => {
  const both = (at: number): readonly string[] => [`1 ${at}`, `1/connectivity ${at}`];

  it('is asked for again with the next answer of the list, which has noticed nothing', async () => {
    const page = await open();
    page.answers(() => null);
    await pass(9 * second);
    expect(page.asked()).toHaveLength(6);
    page.answers();
    await pass(5 * second);
    expect([page.asked(), page.knows()]).toEqual([[], []]);
    await page.listAnswers();
    await pass(second);
    expect([page.asked(), page.knows()]).toEqual([both(14), ['whole', 'day']]);
    await page.listAnswers();
    await pass(second);
    expect(page.asked()).toEqual([]);
  });

  it('is asked for once with each answer of the list, as long as it fails', async () => {
    const page = await open();
    page.answers(() => null);
    await pass(10 * second);
    page.asked();
    for (const at of [10, 25, 40]) {
      await page.listAnswers();
      await pass(15 * second);
      expect(page.asked()).toEqual(both(at));
    }
  });

  it('is asked for once more when the list was away too, whatever the panel said', async () => {
    const page = await open();
    page.answers(() => failure(500));
    await pass(10 * second);
    page.asked();
    await page.listAnswers();
    await pass(5 * second);
    await page.listAnswers(new Error('away'));
    await pass(5 * second);
    expect(page.asked()).toEqual([]);
    await page.listAnswers();
    await pass(5 * second);
    expect(page.asked()).toEqual(both(20));
    await page.listAnswers();
    await pass(5 * second);
    expect(page.asked()).toEqual([]);
  });

  it('is not asked for before the time that a busy panel has named', async () => {
    const page = await open();
    page.answers(() => null);
    await pass(10 * second);
    page.answers(() => failure(503, 40));
    page.asked();
    for (const at of [10, 25, 40]) {
      await page.listAnswers();
      await pass(5 * second);
      expect(page.asked()).toEqual(at === 10 ? both(10) : []);
      if (at === 40) page.answers();
      await pass(10 * second);
    }
    expect(page.asked().map((line) => line.split('.')[0])).toEqual(both(50));
    expect(page.knows()).toEqual(['whole', 'day']);
  });

  it('waits that long also when something is shown, and the list was away meanwhile', async () => {
    const page = await open();
    await pass(second);
    await pass(50 * second);
    page.answers(() => failure(503, 40));
    await pass(15 * second);
    expect(page.asked()).toHaveLength(4);
    await page.listAnswers(new Error('away'));
    await pass(5 * second);
    await page.listAnswers();
    await pass(5 * second);
    expect([page.asked(), page.knows()]).toEqual([[], ['whole', 'day']]);
  });

  it('is not asked for by itself after the session has ended', async () => {
    const page = await open();
    page.answers(() => failure(401));
    await pass(second);
    // they close the window that asks for the password
    act(() => {
      page.session.request.answer(false);
    });
    await pass(5 * second);
    page.asked();
    for (const error of [null, new Error('away'), null]) {
      await page.listAnswers(error);
      await pass(15 * second);
    }
    expect(page.asked()).toEqual([]);
    page.answers();
    await act(() => page.session.tryAgain());
    await pass(second);
    expect(page.asked().toSorted()).toEqual(both(51));
    expect(page.knows()).toEqual(['whole', 'day']);
  });
});
