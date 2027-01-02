import { describe, expect, it } from 'vitest';
import type { NodeRow } from './answers.ts';
import { nodesFrom, patience, type NodesNow } from './nodes-now.ts';

const line = { state: 'ok', latency_ms: 40 } as const;
const second = 1000;
const minute = 60 * second;
const start = Date.parse('2026-03-01T09:30:00+08:00');
/** As the API writes it. */
const written = (time: number): string => `${new Date(time + 8 * 60 * minute).toISOString().slice(0, 19)}+08:00`;

/** A node that was heard of last so many seconds before the first answer. Null: never. */
const row = (id: number, since: number | null, { isHidden = false, at = start } = {}): NodeRow => {
  const silence = since === null ? 0 : (at - start) / second + since;
  const state = since === null ? 'never' : silence >= 600 ? 'offline' : silence >= 180 ? 'late' : 'online';
  return {
    id,
    name: `HK ${id}`,
    address: `${id}.example.com`,
    country: 'HK',
    protocol: 'vless',
    visible: !isHidden,
    level: 0,
    group: 0,
    status: { state, last_check_in: since === null ? null : written(start - since * second), users_online: 0 },
    traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
    carriers: { telecom: line, unicom: line, mobile: line },
    problem: !isHidden && (state === 'offline' || state === 'late') ? state : null,
  };
};
const rows = (...since: readonly (number | null)[]): readonly NodeRow[] =>
  since.map((one, index) => row(index + 1, one));
const first = (all: readonly NodeRow[]): NodesNow =>
  nodesFrom(all, { before: undefined, wasAway: false, at: start, listAt: start });
/** How many stopped together, and how long before the first answer the last of them was heard of. */
const outage = ({ outage: found }: NodesNow): readonly [count: number, since: number] | null =>
  found && [found.count, (start - Date.parse(found.lastCheckIn)) / second];

describe('many nodes that stopped together', () => {
  it('are known from the first answer alone, late or offline', () => {
    expect(outage(first(rows(700, 705, 640, 20)))).toEqual([3, 640]);
    expect(outage(first(rows(200, 210, 230)))).toEqual([3, 200]);
    // some are called offline already, and some not yet
    expect(outage(first(rows(590, 595, 610, 20)))).toEqual([3, 590]);
  });

  it('are three at least', () => {
    expect(outage(first(rows(700, 700)))).toBeNull();
    expect(outage(first(rows(700, 700, 20)))).toBeNull();
  });

  it('are more than half of those that can check in', () => {
    expect(outage(first(rows(700, 700, 700, 20, 20, 20)))).toBeNull();
    expect(outage(first(rows(700, 700, 700, 20, 20)))).toEqual([3, 700]);
    // who never checked in did not stop, and a hidden one cannot check in
    const others = [row(11, null), row(12, null), row(13, null), row(14, 20, { isHidden: true })];
    expect(outage(first([...rows(700, 700, 700, 20, 20), ...others]))).toEqual([3, 700]);
    expect(outage(first([...rows(700, 700), row(3, 700, { isHidden: true })]))).toBeNull();
  });

  it('were heard of last within 90 seconds of each other', () => {
    expect(outage(first(rows(700, 745, 790)))).toEqual([3, 700]);
    expect(outage(first(rows(700, 745, 791)))).toBeNull();
    expect(outage(first(rows(700, 1700, 2700, 3700)))).toBeNull();
  });

  it('do not count one that was down before, and are not hidden by it', () => {
    expect(outage(first(rows(86_400, 700, 710, 720, 20)))).toEqual([3, 700]);
    // the larger of two such moments is meant
    expect(outage(first(rows(5000, 5010, 5020, 700, 710, 720, 730)))).toEqual([4, 700]);
  });
});

describe('what is said of it', () => {
  const next = (before: NodesNow, all: readonly NodeRow[], after: number, wasAway = false): NodesNow =>
    nodesFrom(all, { before, wasAway, at: before.at + after, listAt: start });
  const at = (time: number, ...since: readonly (number | null)[]): readonly NodeRow[] =>
    since.map((one, index) => row(index + 1, one, { at: time }));

  it('is news once, with the first answer already, and not when fewer of them are left', () => {
    let now = first(rows(700, 705, 710, 715, 20));
    expect(now.news.outage).toEqual(now.outage);
    expect(now.outage?.count).toBe(4);
    now = next(now, rows(700, 705, 710, 0, 20), 15 * second);
    expect(outage(now)).toEqual([3, 700]);
    expect(now.news.outage).toBeNull();
    // it is over, and then one more falls silent that had stopped with them
    now = next(now, rows(700, 705, 0, 0, 20), 15 * second);
    expect(now.outage).toBeNull();
    now = next(now, rows(700, 705, 710, 0, 20), 15 * second);
    expect(outage(now)).toEqual([3, 700]);
    expect(now.news.outage).toBeNull();
  });

  it('is news again when they stop at another moment', () => {
    const before = first(rows(700, 705, 710));
    const later = start + 60 * minute;
    const back = nodesFrom(at(later, -3590, -3590, -3590), { before, wasAway: false, at: later, listAt: start });
    expect(back.outage).toBeNull();
    const again = later + 11 * minute;
    const now = nodesFrom(at(again, -3590, -3590, -3590), { before: back, wasAway: false, at: again, listAt: start });
    expect(now.news.outage?.count).toBe(3);
  });

  it('waits until no node is waited for any more', () => {
    const before = first(rows(20, 20, 20, 20));
    const silent = (time: number) => at(time, 20, 20, 20, 20);
    let now = next(before, silent(start + 4 * minute), 4 * minute, true);
    expect(now.nodes.every(({ isAwaited }) => isAwaited)).toBe(true);
    expect(now.outage).toBeNull();
    expect(now.news.outage).toBeNull();
    now = next(now, silent(now.at + patience), patience);
    expect(outage(now)).toEqual([4, 20]);
    expect(now.news.outage).toEqual(now.outage);
  });
});
