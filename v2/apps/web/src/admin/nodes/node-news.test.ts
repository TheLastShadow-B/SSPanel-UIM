import { describe, expect, it } from 'vitest';
import { zh } from '../wording/zh.ts';
import type { NodeRow } from './answers.ts';
import { newsText } from './node-news.ts';
import { nodesFrom, patience, type NodesNow } from './nodes-now.ts';

const line = { state: 'ok', latency_ms: 40 } as const;
const second = 1000;
const start = Date.parse('2026-03-01T09:30:00+08:00');
type State = NodeRow['status']['state'];

const row = (id: number, state: State | 'hidden', problem: NodeRow['problem'] = null): NodeRow => ({
  id,
  name: `HK ${id}`,
  address: `${id}.example.com`,
  country: 'HK',
  protocol: 'vless',
  visible: state !== 'hidden',
  level: 0,
  group: 0,
  status: {
    state: state === 'hidden' ? 'offline' : state,
    last_check_in: new Date(start - 20 * second).toISOString(),
    users_online: 0,
  },
  traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
  carriers: { telecom: line, unicom: line, mobile: line },
  problem: state === 'offline' || state === 'late' ? state : problem,
});

const ago = (time: number): string => `${(start - time) / second} 秒前`;

/** One answer after another, 15 seconds apart. */
function open(...first: readonly NodeRow[]) {
  let now: NodesNow | undefined;
  let at = start;
  const say = (openId: number | null = null): string =>
    now ? newsText(now.news, openId === null ? null : String(openId), zh.nodes, ago) : '';
  const answer = (rows: readonly NodeRow[], { after = 15, wasAway = false } = {}): void => {
    at += after * second;
    now = nodesFrom(rows, { before: now, wasAway, at, listAt: start });
  };
  answer(first);
  return {
    say,
    /** What is said about the next answer. */
    then: (rows: readonly NodeRow[], given?: { after?: number; wasAway?: boolean }, openId?: number) => {
      answer(rows, given);
      return say(openId);
    },
  };
}
const many = (ids: readonly number[], state: State): readonly NodeRow[] => ids.map((id) => row(id, state));

describe('what is said when nodes change', () => {
  it('says which node went offline and which is back, once', () => {
    const page = open(row(1, 'online'), row(2, 'offline'));
    expect(page.say()).toBe('');
    expect(page.then([row(1, 'offline'), row(2, 'offline')])).toBe('HK 1 已离线。');
    expect(page.then([row(1, 'offline'), row(2, 'offline')])).toBe('');
    expect(page.then([row(1, 'online'), row(2, 'online')])).toBe('HK 1、HK 2 恢复在线。');
    expect(page.then([row(1, 'offline'), row(2, 'online')])).toBe('HK 1 已离线。');
    expect(page.then([row(1, 'online'), row(2, 'offline')])).toBe('HK 2 已离线。HK 1 恢复在线。');
  });

  it('names three at most, and the one that is open all the same', () => {
    const others = many([11, 12, 13, 14, 15, 16], 'online');
    const before = [...many([1, 2, 3, 4], 'online'), ...others];
    expect(open(...before).then([...many([1, 2, 3], 'offline'), row(4, 'online'), ...others])).toBe(
      'HK 1、HK 2、HK 3 已离线。',
    );
    const all = [...many([1, 2, 3, 4], 'offline'), ...others];
    expect(open(...before).then(all)).toBe('4 个节点已离线。');
    expect(open(...before).then(all, {}, 3)).toBe('HK 3 等 4 个节点已离线。');
    expect(open(...before).then(all, {}, 11)).toBe('4 个节点已离线。');
  });

  it('says nothing about other problems, and nothing about a node on its way to being offline', () => {
    const page = open(row(1, 'online'), row(2, 'online'), row(3, 'never'));
    expect(page.then([row(1, 'late'), row(2, 'online', 'carrier_down'), row(3, 'never')])).toBe('');
    expect(page.then([row(1, 'late'), row(2, 'online'), row(3, 'online')])).toBe('');
    expect(page.then([row(1, 'offline'), row(2, 'online'), row(3, 'online')])).toBe('HK 1 已离线。');
    // it has checked in once and stopped again: it is not back
    expect(page.then([row(1, 'late'), row(2, 'online'), row(3, 'online')])).toBe('');
    expect(page.then([row(1, 'online'), row(2, 'online'), row(3, 'online')])).toBe('HK 1 恢复在线。');
  });

  it('says nothing about nodes that are waited for, and says it when one of them stays away', () => {
    const page = open(row(1, 'online'), row(2, 'online'), row(3, 'offline'));
    const silent = [row(1, 'offline'), row(2, 'offline'), row(3, 'offline')];
    expect(page.then(silent, { wasAway: true })).toBe('');
    expect(page.then([row(1, 'online'), row(2, 'offline'), row(3, 'offline')])).toBe('');
    const after = patience / second;
    expect(page.then([row(1, 'online'), row(2, 'offline'), row(3, 'offline')], { after })).toBe('HK 2 已离线。');
  });

  it('says nothing about a node that is hidden, shown again, new or deleted', () => {
    const page = open(row(1, 'online'), row(2, 'offline'), row(3, 'online'));
    expect(page.then([row(1, 'hidden'), row(2, 'hidden'), row(3, 'online')])).toBe('');
    expect(page.then([row(1, 'offline'), row(2, 'online'), row(3, 'online'), row(4, 'offline')])).toBe('');
    expect(page.then([row(1, 'offline'), row(2, 'online'), row(4, 'offline')])).toBe('');
  });

  it('says that the one that is open was hidden, once, and nothing of the others', () => {
    const page = open(row(1, 'online'), row(2, 'online'), row(3, 'hidden'));
    const rows = [row(1, 'hidden'), row(2, 'hidden'), row(3, 'hidden')];
    expect(page.then(rows, {}, 2)).toBe('HK 2 已隐藏。');
    expect(page.then(rows, {}, 2)).toBe('');
    // it was hidden before it was opened
    expect(page.then(rows, {}, 3)).toBe('');
    expect(page.then([row(1, 'online'), row(2, 'online'), row(3, 'online')], {}, 2)).toBe('');
  });

  it('says last, and once, that many of them stopped together', () => {
    const page = open(...many([1, 2, 3, 4], 'online'));
    const why = '几乎同时停止上报，问题可能在面板或它的网络，不在节点。';
    page.then(many([1, 2, 3, 4], 'late'));
    expect(page.then(many([1, 2, 3, 4], 'offline'), { after: patience / second })).toBe(
      `4 个节点已离线。4 个节点在 20 秒前${why}`,
    );
    expect(page.then(many([1, 2, 3, 4], 'offline'))).toBe('');
    // also with the first answer
    expect(open(...many([1, 2, 3], 'offline')).say()).toBe(`3 个节点在 20 秒前${why}`);
  });
});
