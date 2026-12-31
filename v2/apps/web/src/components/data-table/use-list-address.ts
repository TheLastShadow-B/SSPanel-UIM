import { useNavigate, useSearch } from '@tanstack/react-router';
import { readAddress, writeAddress, type ListRules, type ListState } from './address.ts';
import type { Column, Filter } from './column.ts';
import { useListState } from './use-list-state.ts';

/** What the columns and filters of a list allow in its address. */
export const rulesOf = <Row extends object>(
  columns: readonly Column<Row>[],
  filters: readonly Filter<Row>[],
): ListRules => ({
  sortable: columns.filter((column) => column.sortable).map((column) => column.id),
  filters: Object.fromEntries(filters.map(({ id, options }) => [id, options.map(({ value }) => value)])),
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

/** Which item is open beside the list. "Back" closes it, because opening it is a step of its own. */
export function useOpenItem(): { readonly openId: string | null; readonly open: (id: string | null) => void } {
  const address: Readonly<Record<string, unknown>> = useSearch({ strict: false });
  const navigate = useNavigate();
  const openId = typeof address['open'] === 'string' ? address['open'] : null;
  return {
    openId,
    open: (id) => {
      void navigate({
        to: '.',
        // going from one open item to the next is not a step back to each of them
        replace: openId !== null,
        resetScroll: false,
        search: (old: object) => ({ ...old, open: id ?? undefined }),
      });
    },
  };
}
