// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyList, readAddress, writeAddress, type ListState } from '../../components/data-table/address.ts';
import { rulesOf } from '../../components/data-table/use-list-address.ts';
import { WordingContext } from '../wording/index.ts';
import { zh } from '../wording/zh.ts';
import { columnsOf, filtersOf } from './columns.tsx';
import type { Node } from './condition.ts';
import { Summary } from './summary.tsx';

afterEach(cleanup);

const line = { state: 'ok', latency_ms: 40 } as const;
const node = (id: number, changes: Partial<Node> = {}): Node => ({
  id,
  name: `Node ${id}`,
  label: `Node ${id}`,
  address: `${id}.example.com`,
  country: 'HK',
  protocol: 'vless',
  visible: true,
  level: 0,
  group: 0,
  status: { state: 'online', last_check_in: null, users_online: 0 },
  traffic: { used_bytes: 1, limit_bytes: null, reset_day: null },
  carriers: { telecom: line, unicom: line, mobile: line },
  problem: null,
  isAwaited: false,
  wasOffline: false,
  isGone: false,
  ...changes,
});
const offline = { status: { state: 'offline', last_check_in: null, users_online: 0 }, problem: 'offline' } as const;
const nodes = [
  node(1, offline),
  node(2, { problem: 'carrier_slow' }),
  node(3, { problem: 'out_of_traffic' }),
  node(4),
  node(5, { visible: false, ...offline }),
];

function show(all: readonly Node[], list: ListState = emptyList) {
  const onListChange = vi.fn<(list: ListState) => void>();
  const summary = createElement(Summary, { nodes: all, list, onListChange });
  render(createElement(WordingContext, { value: zh }, summary));
  return {
    texts: () => screen.getAllByRole('listitem').map((item) => item.textContent.trim()),
    press: (name: string) => {
      fireEvent.click(screen.getByRole('button', { name }));
      return onListChange.mock.lastCall?.[0];
    },
  };
}

describe('the numbers above the list', () => {
  it('are a sum, the worst first', () => {
    expect(show(nodes).texts()).toEqual(['离线 1', '有问题 2', '正常 1', '已隐藏 1']);
  });

  it('name the nodes that are waited for only while there are some', () => {
    expect(show([...nodes, node(6, { ...offline, isAwaited: true })]).texts()).toEqual([
      '离线 1',
      '有问题 2',
      '正常 1',
      '已隐藏 1',
      '等待上报 1',
    ]);
    cleanup();
    // whoever looks at them can go back to all nodes when there are none any more
    const page = show(nodes, { ...emptyList, filters: { state: ['awaited'] } });
    expect(page.texts()).toContain('等待上报 0');
    expect(page.press('等待上报 0')).toEqual(emptyList);
  });

  it('show exactly their nodes when they are pressed, whatever was searched for before', () => {
    const sort = { column: 'users', descending: true };
    const before = { search: 'jp', sort, filters: { country: ['JP'] } };
    const page = show([...nodes, node(6, { ...offline, isAwaited: true })], before);
    for (const text of page.texts()) {
      const list = page.press(text);
      expect(list).toMatchObject({ search: '', sort });
      const [filter] = filtersOf(zh.nodes, nodes, emptyList);
      const chosen = list?.filters[filter?.id ?? ''] ?? [];
      const found = [...nodes, node(6, { ...offline, isAwaited: true })].filter((one) =>
        chosen.includes(String(filter?.value(one))),
      );
      expect(Object.keys(list?.filters ?? {})).toEqual(['state']);
      expect(text.endsWith(` ${found.length}`), text).toBe(true);
    }
  });

  it('live in the address, and an address from before shows all nodes', () => {
    const rules = rulesOf(columnsOf(zh.nodes), filtersOf(zh.nodes, [], emptyList));
    for (const kind of ['offline', 'problem', 'fine', 'hidden', 'awaited']) {
      const list = { ...emptyList, filters: { state: [kind] } };
      expect(readAddress(writeAddress(list, rules), rules)).toEqual(list);
    }
    for (const kind of ['online', 'late', 'never']) expect(readAddress({ state: kind }, rules)).toEqual(emptyList);
  });

  it('are choices of the filter as well, the nodes that are waited for only while there are some', () => {
    const choices = (all: readonly Node[], list = emptyList) =>
      filtersOf(zh.nodes, all, list)
        .find(({ id }) => id === 'state')
        ?.options.map(({ label }) => label);
    expect(choices(nodes)).toEqual(['离线', '有问题', '正常', '已隐藏']);
    expect(choices([node(1, { isAwaited: true })])).toContain('等待上报');
    expect(choices(nodes, { ...emptyList, filters: { state: ['awaited'] } })).toContain('等待上报');
  });
});

describe('the column of a carrier', () => {
  it('sorts one that is down as the slowest of all, and leaves out what nobody knows', () => {
    const column = columnsOf(zh.nodes).find(({ id }) => id === 'telecom');
    const value = (telecom: Node['carriers']['telecom'], changes: Partial<Node> = {}) =>
      column?.value(node(1, { carriers: { telecom, unicom: line, mobile: line }, ...changes }));
    expect(value({ state: 'slow', latency_ms: 900 })).toBe(900);
    expect(value({ state: 'down', latency_ms: null })).toBeGreaterThan(60_000);
    // also when the last packets that came back were quick
    expect(value({ state: 'down', latency_ms: 30 })).toBeGreaterThan(60_000);
    expect(value({ state: 'unknown', latency_ms: null })).toBeNull();
    expect(value({ state: 'down', latency_ms: null }, { visible: false })).toBeNull();
  });
});
