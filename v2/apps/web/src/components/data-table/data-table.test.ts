// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { componentsZh } from '../../wording/shared.zh.ts';
import type { Neighbours } from '../side-panel.tsx';
import { ComponentWordingProvider } from '../wording.ts';
import { emptyList, type ListState } from './address.ts';
import { DataTable } from './data-table.tsx';

interface Item {
  readonly id: string;
  readonly size: number;
}
const items = (sizes: Readonly<Record<string, number>>): readonly Item[] =>
  Object.entries(sizes).map(([id, size]) => ({ id, size }));
const minute = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A list that is sorted by the size. With `isKnown` its rows are there at once, from an earlier visit to the page. */
function open(
  sizes: Readonly<Record<string, number>>,
  more: { openId?: string; list?: ListState; isKnown?: boolean } = {},
) {
  let answers = 0;
  let neighbours: Neighbours | undefined;
  const tell = (now: Neighbours): void => {
    neighbours = now;
  };
  function Page({ rows, at, openId }: { rows: readonly Item[] | null; at: number; openId: string | null }) {
    const [list, setList] = useState(more.list ?? { ...emptyList, sort: { column: 'size', descending: false } });
    const table = createElement(DataTable<Item>, {
      name: 'Items',
      load: rows ? { state: 'ready', rows, at } : { state: 'loading' },
      columns: [
        { id: 'name', header: 'Name', value: ({ id }) => id, phone: 'title' },
        { id: 'size', header: 'Size', value: ({ size }) => size, sortable: true },
      ],
      rowId: ({ id }) => id,
      rowName: ({ id }) => id,
      list,
      onListChange: setList,
      onOpen: () => undefined,
      openId,
      onNeighboursChange: tell,
      empty: { title: 'None' },
      failedTitle: 'Failed',
    });
    return createElement(ComponentWordingProvider, { value: componentsZh }, table);
  }
  let shown = { rows: items(sizes), at: answers, openId: more.openId ?? null };
  const page = render(createElement(Page, more.isKnown ? shown : { ...shown, rows: null }));
  page.rerender(createElement(Page, shown));
  const draw = (change: Partial<typeof shown>): void => {
    shown = { ...shown, ...change };
    page.rerender(createElement(Page, shown));
  };
  return {
    names: () => [...document.querySelectorAll('[data-row]')].map((row) => row.getAttribute('data-row')).join(' '),
    neighbours: () => neighbours,
    answer: (next: Readonly<Record<string, number>>) => {
      draw({ rows: items(next), at: ++answers });
    },
    open: (openId: string | null) => {
      draw({ openId });
    },
    wait: (milliseconds: number) => {
      act(() => {
        vi.advanceTimersByTime(milliseconds);
      });
    },
  };
}

describe('a list with an open item', () => {
  it('takes its right order with the next answer after a minute without a sign of life, and tells the new neighbours', () => {
    const page = open({ a: 1, b: 2, c: 3 }, { openId: 'b' });
    expect(page.names()).toBe('a b c');
    expect(page.neighbours()).toEqual({ previous: 'a', next: 'c' });
    page.answer({ a: 9, b: 2, c: 3 });
    expect(page.names()).toBe('a b c');
    page.wait(minute);
    expect(page.names()).toBe('a b c');
    page.answer({ a: 9, b: 2, c: 3 });
    expect(page.names()).toBe('b c a');
    expect(page.neighbours()).toEqual({ previous: null, next: 'c' });
  });

  it('leads from an item that is not in the list to the first one, and from none to nowhere', () => {
    const page = open({ a: 1, b: 2 }, { openId: 'z' });
    expect(page.neighbours()).toEqual({ previous: null, next: 'a' });
    page.open(null);
    expect(page.neighbours()).toEqual({ previous: null, next: null });
  });
});

describe('a list that was known from an earlier visit', () => {
  it('takes its right order with the answer that comes within five seconds, and with that one only', () => {
    const page = open({ a: 1, b: 2, c: 3 }, { isKnown: true });
    page.wait(4_900);
    page.answer({ a: 9, b: 2, c: 3 });
    expect(page.names()).toBe('b c a');
    page.answer({ a: 1, b: 2, c: 3 });
    expect(page.names()).toBe('b c a');
  });

  it('keeps its rows in their places when the answer comes later', () => {
    const page = open({ a: 1, b: 2, c: 3 }, { isKnown: true });
    page.wait(5_100);
    page.answer({ a: 9, b: 2, c: 3 });
    expect(page.names()).toBe('a b c');
  });
});

describe('the button that clears the filters', () => {
  it('goes, and leaves the keyboard in the search', () => {
    open({ a: 1, b: 2 }, { list: { ...emptyList, search: 'b' } });
    const button = screen.getByRole('button', { name: '清除筛选' });
    button.focus();
    fireEvent.click(button);
    expect(button.isConnected).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });
});
