import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { scrollKeyOf } from '../scroll-key.ts';
import { readAddress, sameList, writeAddress, type ListRules, type ListState } from './address.ts';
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

/** What was chosen in a list while one of its items was open. */
interface Chosen {
  readonly list: ListState;
  /** The entry of the list in the history, which the item was opened from. */
  readonly place: string;
  /** What the address of that entry says instead, once the item is closed and the browser is there. */
  readonly instead: ListState | null;
}

/** What becomes of it as the browser goes from one entry to another. Null: there is nothing to take over. */
function stillChosen(
  chosen: Chosen | null,
  { inAddress, entry, isOpen }: { readonly inAddress: ListState; readonly entry: string; readonly isOpen: boolean },
): Chosen | null {
  // until the entry of the list says it too
  if (chosen?.instead) return sameList(inAddress, chosen.instead) ? chosen : null;
  if (entry !== chosen?.place) return null;
  if (isOpen) return chosen;
  return sameList(inAddress, chosen.list) ? null : { ...chosen, instead: inAddress };
}

/**
 * Keeps what is chosen in a list in the address, so it can be bookmarked, sent to somebody, and survives a reload.
 *
 * In the history the list is one entry and the item that was opened from it is the next one, however many items follow
 * each other there and whatever is chosen meanwhile. Closing the item leads back to the entry of the list, which then
 * takes over what was chosen. So the next "back" always leaves the list.
 */
export function useListAddress(rules: ListRules): [ListState, (list: ListState) => void] {
  const address: Readonly<Record<string, unknown>> = useSearch({ strict: false });
  const entry = useLocation({ select: scrollKeyOf });
  const navigate = useNavigate();
  const router = useRouter();
  const inAddress = readAddress(address, rules);
  const write = (list: ListState): void => {
    void navigate({
      to: '.',
      replace: true,
      resetScroll: false,
      search: (old: object) => ({ ...old, ...writeAddress(list, rules) }),
      state: true,
    });
  };

  const [before, setChosen] = useState<Chosen | null>(null);
  const chosen = stillChosen(before, { inAddress, entry, isOpen: address['open'] !== undefined });
  if (chosen !== before) setChosen(chosen);
  const isBack = chosen !== null && chosen.instead !== null;
  const takeOver = useEffectEvent(() => {
    if (chosen) write(chosen.list);
  });
  useEffect(() => {
    if (isBack) takeOver();
  }, [isBack]);

  const [list, change] = useListState(isBack ? chosen.list : inAddress, write);
  return [
    list,
    (next) => {
      const { place } = router.latestLocation.state;
      setChosen(place === undefined ? null : { list: next, place, instead: null });
      change(next);
    },
  ];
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
        search: (old: object) => ({
          ...old,
          open: id ?? undefined,
          // the next item shows the same part of it, and one that is opened from the list its first
          ...((id === null || openId === null) && { part: undefined }),
        }),
        state: openId === null ? { place: scrollKeyOf(here) } : id === null ? {} : true,
      });
    },
  };
}

/**
 * Which part of the open item is shown, such as its settings. The address names it after the item, as in
 * `?open=12&part=settings`, unless it is the first. It is no step of its own: "back" still closes the item.
 */
export function useOpenPart<Part extends string>(
  parts: readonly [Part, ...Part[]],
): { readonly part: Part; readonly show: (part: Part) => void } {
  const address: Readonly<Record<string, unknown>> = useSearch({ strict: false });
  const navigate = useNavigate();
  const [first] = parts;
  return {
    part: parts.find((one) => one === address['part']) ?? first,
    show: (part) => {
      void navigate({
        to: '.',
        replace: true,
        resetScroll: false,
        search: (old: object) => ({ ...old, part: part === first ? undefined : part }),
        state: true,
      });
    },
  };
}
