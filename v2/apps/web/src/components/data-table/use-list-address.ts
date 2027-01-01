import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { scrollKeyOf } from '../scroll-key.ts';
import { readAddress, writeAddress, type ListRules, type ListState } from './address.ts';
import type { Column, Filter } from './column.ts';
import { useListState } from './use-list-state.ts';

/** What the columns and filters of a list allow in its address. */
export const rulesOf = <Row extends object>(
  columns: readonly Column<Row>[],
  filters: readonly Filter<Row>[],
): ListRules => ({
  sortable: columns.filter((column) => column.sortable).map((column) => column.id),
  filters: Object.fromEntries(
    filters.map(({ id, options, accepts }) => [id, accepts ?? options.map(({ value }) => value)]),
  ),
});

/** Keeps what is chosen in a list in the address, so it can be bookmarked, sent to somebody, and survives a reload. */
export function useListAddress(rules: ListRules): [ListState, (list: ListState) => void] {
  const address: Readonly<Record<string, unknown>> = useSearch({ strict: false });
  const navigate = useNavigate();
  return useListState(readAddress(address, rules), (list) => {
    void navigate({
      to: '.',
      replace: true,
      resetScroll: false,
      search: (old: object) => ({ ...old, ...writeAddress(list, rules) }),
    });
  });
}

/**
 * Which item is open beside the list. "Back" closes it, because opening it is a step of its own; and closing it is the
 * same as "back", so that the next "back" leads to where somebody was before the list.
 */
export function useOpenItem(): { readonly openId: string | null; readonly open: (id: string | null) => void } {
  const address: Readonly<Record<string, unknown>> = useSearch({ strict: false });
  const navigate = useNavigate();
  const router = useRouter();
  const openId = typeof address['open'] === 'string' ? address['open'] : null;
  // a second press comes before the first one has led anywhere, and must not lead one step further
  const isGoingBack = useRef(false);
  useEffect(() => {
    isGoingBack.current = false;
  }, [openId]);
  return {
    openId,
    open: (id) => {
      const here = router.latestLocation;
      if (id === null && here.state.place !== undefined) {
        if (!isGoingBack.current) window.history.back();
        isGoingBack.current = true;
        return;
      }
      void navigate({
        to: '.',
        // going from one open item to the next is not a step back to each of them
        replace: openId !== null,
        resetScroll: false,
        search: (old: object) => ({ ...old, open: id ?? undefined }),
        state: openId === null ? { place: scrollKeyOf(here) } : id === null ? {} : true,
      });
    },
  };
}
