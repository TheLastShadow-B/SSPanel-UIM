import { nodeProblems, nodeProtocols, nodeStates } from '@panel/contract';
import { describe, expect, it } from 'vitest';
import { readRows, readStatus, type NodeRow } from './answers.ts';
import { conditionOf, countOf, statesOf } from './condition.ts';
import { isListOutdated, nodesFrom, patience, withStatus, type NodesNow } from './nodes-now.ts';

const line = { state: 'ok', latency_ms: 40 } as const;

const row = (id: number, changes: Partial<NodeRow> & { state?: NodeRow['status']['state'] } = {}): NodeRow => {
  const { state = 'online', ...others } = changes;
  const isVisible = others.visible ?? true;
  return {
    id,
    name: `Node ${id}`,
    address: `${id}.example.com`,
    country: 'HK',
    protocol: 'vless',
    visible: true,
    level: 0,
    group: 0,
    status: { state, last_check_in: '2026-03-01T09:29:40+08:00', users_online: 3 },
    traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
    carriers: { telecom: line, unicom: line, mobile: line },
    problem: isVisible && (state === 'offline' || state === 'late') ? state : null,
    ...others,
  };
};

const first = (rows: readonly NodeRow[], now = 0): NodesNow =>
  nodesFrom(rows, { before: undefined, wasAway: false, now, listAt: now });
const next = (before: NodesNow, rows: readonly NodeRow[], now: number, wasAway = false): NodesNow =>
  nodesFrom(rows, { before, wasAway, now, listAt: before.listAt });
const conditions = ({ nodes }: NodesNow): Record<number, string> =>
  Object.fromEntries(nodes.map((node) => [node.id, conditionOf(node)]));

describe('the answers', () => {
  it('knows every word of the contract', () => {
    const rows = [
      ...nodeStates.map((state, at) => row(at + 1, { state })),
      ...nodeProblems.map((problem, at) => row(at + 11, { problem })),
      ...nodeProtocols.map((protocol, at) => row(at + 31, { protocol })),
      row(50, { carriers: { telecom: { state: 'not_tested', latency_ms: null }, unicom: line, mobile: line } }),
    ];
    expect(readRows({ data: rows })).toHaveLength(rows.length);
    expect(readStatus({ data: rows })).toHaveLength(rows.length);
  });

  it('refuses what is not promised', () => {
    expect(() => readRows({ data: [{ ...row(1), visible: 1 }] })).toThrow(TypeError);
    expect(() => readStatus({ data: [{ ...row(1), status: null }] })).toThrow(TypeError);
  });
});

describe('the order', () => {
  it('has what needs somebody first, the worst at the top, then the others by name, and the hidden ones last', () => {
    const rows = [
      row(1, { name: 'HK 10' }),
      row(2, { name: 'HK 2' }),
      row(3, { problem: 'not_measured' }),
      row(4, { problem: 'carrier_slow' }),
      row(5, { problem: 'carrier_down' }),
      row(6, { problem: 'out_of_traffic' }),
      row(7, { state: 'late' }),
      row(8, { name: 'B', state: 'offline' }),
      row(9, { name: 'A', state: 'offline' }),
      row(10, { name: 'AA', state: 'never' }),
      row(11, { name: 'AB', state: 'offline', visible: false }),
      row(12, { name: 'AC', state: 'never', visible: false }),
    ];
    expect(first(rows).nodes.map(({ id }) => id)).toEqual([9, 8, 10, 7, 6, 5, 4, 3, 2, 1, 11, 12]);
  });

  it('tells nodes apart that have the same name, or none', () => {
    const { nodes } = first([row(1, { name: 'HK' }), row(2, { name: ' HK ' }), row(3, { name: '  ' }), row(4)]);
    expect(Object.fromEntries(nodes.map(({ id, label }) => [id, label]))).toEqual({
      1: 'HK #1',
      2: 'HK #2',
      3: '#3',
      4: 'Node 4',
    });
  });
});

describe('a node that has never checked in', () => {
  it('has a problem when customers can see it', () => {
    const { nodes } = first([row(1, { state: 'never' }), row(2, { state: 'never', visible: false }), row(3)]);
    expect(nodes.map(statesOf)).toEqual([['never', 'problem'], ['online'], []]);
    expect(countOf(nodes)).toEqual({ online: 1, problem: 1, offline: 0, hidden: 1 });
  });
});

describe('a hidden node', () => {
  it('is hidden and nothing else', () => {
    const { nodes } = first([row(1, { visible: false, state: 'offline' }), row(2)]);
    expect(nodes.map(conditionOf).toSorted()).toEqual(['hidden', 'online']);
    expect(nodes.flatMap(statesOf)).toEqual(['online']);
    expect(countOf(nodes)).toEqual({ online: 1, problem: 0, offline: 0, hidden: 1 });
  });
});

describe('whether the list has to be read again', () => {
  const before = first([row(1), row(2), row(3, { visible: false, state: 'offline' })]);
  it('stays with the nodes that it has', () => {
    expect(isListOutdated(before, [row(1, { state: 'late' }), row(2), before.nodes[2] ?? row(3)], 1000)).toBe(false);
  });
  it('is read again for a node that is new, or gone, or in the place of another', () => {
    const hidden = row(3, { visible: false, state: 'offline' });
    expect(isListOutdated(before, [row(1), row(2), hidden, row(4)], 1000)).toBe(true);
    expect(isListOutdated(before, [row(1), hidden], 1000)).toBe(true);
    expect(isListOutdated(before, [row(1), hidden, row(4)], 1000)).toBe(true);
  });
  it('is read again when a node was hidden or is no longer', () => {
    const hidden = row(3, { visible: false, state: 'offline' });
    expect(isListOutdated(before, [row(1, { state: 'late', problem: null }), row(2), hidden], 1000)).toBe(true);
    expect(isListOutdated(before, [row(1), row(2), row(3, { state: 'offline' })], 1000)).toBe(true);
  });
  it('is read again after a while, because names and limits change too', () => {
    expect(isListOutdated(before, before.nodes, 5 * 60_000)).toBe(true);
  });
  it('takes what is new and leaves out what is gone', () => {
    const { id, status, traffic, carriers, problem } = row(1, { state: 'late' });
    const rows = withStatus(before, [
      { id, status, traffic: { used_bytes: traffic.used_bytes + 5 }, carriers, problem },
    ]);
    expect(rows).toMatchObject([
      { id: 1, name: 'Node 1', problem: 'late', traffic: { used_bytes: 6, limit_bytes: null } },
    ]);
  });
});

describe('waiting for the nodes', () => {
  const five = [1, 2, 3, 4, 5];
  const online = first(five.map((id) => row(id, id === 5 ? { state: 'offline' } : {})));

  it('alarms when one node goes offline', () => {
    const now = next(
      online,
      five.map((id) => row(id, id > 3 ? { state: 'offline' } : {})),
      1000,
    );
    expect(conditions(now)).toEqual({ 1: 'online', 2: 'online', 3: 'online', 4: 'offline', 5: 'offline' });
  });

  it('waits when most of them fall silent at once, but not for one that was offline before', () => {
    const silent = five.map((id) => row(id, { state: id === 1 ? 'online' : 'offline' }));
    const now = next(online, silent, 1000);
    expect(conditions(now)).toEqual({ 1: 'online', 2: 'awaited', 3: 'awaited', 4: 'awaited', 5: 'offline' });
    expect(countOf(now.nodes)).toEqual({ online: 1, problem: 1, offline: 1, hidden: 0 });
    // one of them comes back, and one more falls silent
    const later = next(
      now,
      five.map((id) => row(id, { state: id === 2 ? 'online' : 'late' })),
      16_000,
    );
    expect(conditions(later)).toEqual({ 1: 'awaited', 2: 'online', 3: 'awaited', 4: 'awaited', 5: 'late' });
    // the time is not made longer by that
    const over = next(later, silent, 1000 + patience);
    expect(conditions(over)).toEqual({ 1: 'online', 2: 'offline', 3: 'offline', 4: 'offline', 5: 'offline' });
    // and it does not begin again by itself
    expect(conditions(next(over, silent, 1000 + patience + 15_000))[3]).toBe('offline');
  });

  it('waits for each of them after the server could not be reached', () => {
    const one = five.map((id) => row(id, id > 3 ? { state: 'offline' } : {}));
    expect(conditions(next(online, one, 1000, true))).toMatchObject({ 4: 'awaited', 5: 'offline' });
  });

  it('waits for all when the server could not be reached before the first answer', () => {
    const now = nodesFrom([row(1, { state: 'offline' }), row(2, { state: 'never' })], {
      before: undefined,
      wasAway: true,
      now: 0,
      listAt: 0,
    });
    expect(conditions(now)).toEqual({ 1: 'awaited', 2: 'never' });
  });

  it('never waits for a hidden node', () => {
    const hidden = five.map((id) => row(id, { state: 'offline', visible: id !== 1 }));
    expect(conditions(next(online, hidden, 1000))[1]).toBe('hidden');
  });
});
