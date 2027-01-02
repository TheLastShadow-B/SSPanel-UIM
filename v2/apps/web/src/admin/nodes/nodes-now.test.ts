import { nodeProblems, nodeProtocols, nodeStates } from '@panel/contract';
import { describe, expect, it } from 'vitest';
import { readRows, readStatus, type NodeRow } from './answers.ts';
import { conditionOf, countOf, kindOf } from './condition.ts';
import { isListOutdated, nodesFrom, patience, withStatus, type NodesNow } from './nodes-now.ts';

const line = { state: 'ok', latency_ms: 40 } as const;
const second = 1000;
const minute = 60 * second;
/** When the first answer comes. */
const start = Date.parse('2026-03-01T09:30:00+08:00');

const row = (
  id: number,
  changes: Partial<NodeRow> & {
    state?: NodeRow['status']['state'];
    /** How long before the first answer it was heard of last, in milliseconds. */
    since?: number;
  } = {},
): NodeRow => {
  const { state = 'online', since = 20 * second, ...others } = changes;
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
    status: {
      state,
      last_check_in: state === 'never' ? null : new Date(start - since).toISOString(),
      users_online: 3,
    },
    traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
    carriers: { telecom: line, unicom: line, mobile: line },
    problem: isVisible && (state === 'offline' || state === 'late') ? state : null,
    ...others,
  };
};

const first = (rows: readonly NodeRow[], at = start): NodesNow =>
  nodesFrom(rows, { before: undefined, wasAway: false, at, listAt: at });
const next = (before: NodesNow, rows: readonly NodeRow[], at: number, wasAway = false): NodesNow =>
  nodesFrom(rows, { before, wasAway, at, listAt: before.listAt });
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
    expect(() => readStatus({ data: [{ ...row(1), visible: undefined }] })).toThrow(TypeError);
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

  it('gives a name to those of whose own nothing can be seen', () => {
    const names = ['', ' \t', '\u200b\u2060\ufeff', '\u200bHK'];
    const rows = names.map((name, index) => row(index + 1, { name }));
    const given = { before: undefined, wasAway: false, at: start, listAt: start, unnamed: 'no name' };
    const { nodes } = nodesFrom(rows, given);
    expect(nodes.toSorted((a, b) => a.id - b.id).map(({ label }) => label)).toEqual([
      ...['no name #1', 'no name #2', 'no name #3'],
      '\u200bHK',
    ]);
  });
});

describe('a node that has never checked in', () => {
  it('has a problem when customers can see it', () => {
    const { nodes } = first([row(1, { state: 'never' }), row(2, { state: 'never', visible: false }), row(3)]);
    expect(nodes.map(kindOf)).toEqual(['problem', 'fine', 'hidden']);
  });
});

describe('a hidden node', () => {
  it('is hidden and nothing else', () => {
    const { nodes } = first([row(1, { visible: false, state: 'offline' }), row(2)]);
    expect(nodes.map(conditionOf).toSorted()).toEqual(['hidden', 'online']);
    expect(nodes.map(kindOf)).toEqual(['fine', 'hidden']);
  });
});

describe('the kinds of nodes', () => {
  const nodes = [
    ...nodeStates.map((state, at) => row(at + 1, { state })),
    ...nodeStates.map((state, at) => row(at + 11, { state, visible: false })),
    ...nodeProblems.map((problem, at) => row(at + 21, { problem })),
  ];

  it('counts each node once, whatever there is to say about it', () => {
    const counts = countOf(first(nodes).nodes);
    expect(Object.values(counts).reduce((sum, count) => sum + count)).toBe(nodes.length);
    expect(counts).toEqual({
      // by its state, and by its problem
      offline: 2,
      problem: nodeStates.length - 2 + nodeProblems.length - 1,
      fine: 1,
      hidden: nodeStates.length,
      awaited: 0,
    });
  });

  it('has none for a row whose node is gone', () => {
    const gone = first([row(1), row(2)]).nodes.map((node) => ({ ...node, isGone: true }));
    expect(gone.map(kindOf)).toEqual([null, null]);
  });
});

describe('whether the list has to be read again', () => {
  const before = first([row(1), row(2), row(3, { visible: false, state: 'offline' })]);
  const soon = start + second;
  it('stays with the nodes that it has, whatever happens to them', () => {
    const status = [row(1, { state: 'late' }), row(2, { visible: false }), row(3, { state: 'offline' })];
    expect(isListOutdated(before, status, soon)).toBe(false);
  });
  it('is read again for a node that is new, or gone, or in the place of another', () => {
    expect(isListOutdated(before, [row(1), row(2), row(3), row(4)], soon)).toBe(true);
    expect(isListOutdated(before, [row(1), row(3)], soon)).toBe(true);
    expect(isListOutdated(before, [row(1), row(3), row(4)], soon)).toBe(true);
  });
  it('is read again after a while, because names and limits change too', () => {
    expect(isListOutdated(before, before.nodes, start + 5 * minute - 1)).toBe(false);
    expect(isListOutdated(before, before.nodes, start + 5 * minute)).toBe(true);
  });
  it('takes what is new and leaves out what is gone', () => {
    const { id, visible, status, traffic, carriers, problem } = row(1, { state: 'late' });
    const rows = withStatus(before, [
      { id, visible, status, traffic: { used_bytes: traffic.used_bytes + 5 }, carriers, problem },
    ]);
    expect(rows).toMatchObject([
      { id: 1, name: 'Node 1', problem: 'late', traffic: { used_bytes: 6, limit_bytes: null } },
    ]);
  });
  it('hears with the next answer that a node was hidden, or is shown again', () => {
    const status = [row(1, { visible: false }), row(2), row(3, { state: 'offline' })];
    expect(conditions(next(before, withStatus(before, status), soon))).toEqual({
      1: 'hidden',
      2: 'online',
      3: 'offline',
    });
  });
});

describe('waiting for the nodes', () => {
  const five = [1, 2, 3, 4, 5];
  const day = 24 * 60 * minute;
  /** Number 5 has been down for a day. */
  const all = (silent: readonly number[], state: 'late' | 'offline' = 'offline'): readonly NodeRow[] =>
    five.map((id) =>
      row(id, { ...(id === 5 && { state: 'offline', since: day }), ...(silent.includes(id) && { state }) }),
    );
  const online = first(all([]));

  it('shows what the panel says when the page is opened, also when it could not be reached at first', () => {
    const given = { before: undefined, wasAway: true, at: start, listAt: start };
    expect(conditions(nodesFrom(all([1, 2, 3, 4]), given))).toEqual({
      1: 'offline',
      2: 'offline',
      3: 'offline',
      4: 'offline',
      5: 'offline',
    });
  });

  it('alarms when one node goes offline', () => {
    const now = next(online, all([4]), start + 15 * second);
    expect(conditions(now)).toEqual({ 1: 'online', 2: 'online', 3: 'online', 4: 'offline', 5: 'offline' });
  });

  it('waits when most of them fall silent at once, but not for one that was offline before', () => {
    const begun = start + 15 * second;
    const now = next(online, all([2, 3, 4]), begun);
    expect(conditions(now)).toEqual({ 1: 'online', 2: 'awaited', 3: 'awaited', 4: 'awaited', 5: 'offline' });
    expect(countOf(now.nodes)).toEqual({ offline: 1, problem: 0, fine: 1, hidden: 0, awaited: 3 });
    // one of them comes back, and one more falls silent
    const later = next(now, all([1, 3, 4], 'late'), begun + 15 * second);
    expect(conditions(later)).toEqual({ 1: 'awaited', 2: 'online', 3: 'awaited', 4: 'awaited', 5: 'offline' });
    // the time is not made longer by that
    expect(conditions(next(later, all([2, 3, 4]), begun + patience - 1))[3]).toBe('awaited');
    const over = next(later, all([2, 3, 4]), begun + patience);
    expect(conditions(over)).toEqual({ 1: 'online', 2: 'offline', 3: 'offline', 4: 'offline', 5: 'offline' });
    // and it does not begin again by itself
    expect(conditions(next(over, all([2, 3, 4]), begun + patience + 15 * second))[3]).toBe('offline');
  });

  it('only knows that they fell silent together when the last answer is a minute old at most', () => {
    expect(conditions(next(online, all([1, 2, 3, 4]), start + minute))[1]).toBe('awaited');
    expect(conditions(next(online, all([1, 2, 3, 4]), start + minute + 1))[1]).toBe('offline');
    expect(conditions(next(online, all([1, 2, 3, 4]), start + 60 * minute))[1]).toBe('offline');
  });

  it('waits after the panel was away for those that were online when it was last there', () => {
    const rows = [
      row(1, { state: 'offline', since: 3 * minute - 1 }),
      row(2, { state: 'offline', since: 3 * minute }),
      row(3, { state: 'offline', since: day }),
      // it was heard of after the last answer
      row(4, { state: 'late', since: -30 * second }),
      row(5),
    ];
    const now = next(first(rows), rows, start + 11 * minute, true);
    expect(conditions(now)).toEqual({ 1: 'awaited', 2: 'offline', 3: 'offline', 4: 'awaited', 5: 'online' });
    expect(conditions(next(first(rows), rows, start + 11 * minute))[1]).toBe('offline');
  });

  it('still waits for them when the panel goes away once more', () => {
    const silent = all([1, 2, 3, 4]);
    const back = next(online, silent, start + 11 * minute, true);
    expect(conditions(back)[1]).toBe('awaited');
    const backAgain = next(back, silent, start + 14 * minute, true);
    expect(conditions(backAgain)).toMatchObject({ 1: 'awaited', 5: 'offline' });
    expect(conditions(next(backAgain, silent, start + 14 * minute + patience))[1]).toBe('offline');
  });

  it('never waits for a hidden node', () => {
    const hidden = all([1, 2, 3, 4]).map((one) => ({ ...one, visible: one.id !== 1 }));
    expect(conditions(next(online, hidden, start + 15 * second))).toMatchObject({ 1: 'hidden', 2: 'awaited' });
  });
});
