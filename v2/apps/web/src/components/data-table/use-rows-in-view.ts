import { defaultRangeExtractor, useWindowVirtualizer } from '@tanstack/react-virtual';
import type { RefCallback } from 'react';

export interface RowsInView {
  /** "gap" is the height of the rows left out right above this one, in pixels. */
  readonly rows: readonly { readonly index: number; readonly key: string; readonly gap: number }[];
  /** The height of the rows left out below the last one. */
  readonly after: number;
  readonly measure: RefCallback<Element>;
  readonly scrollTo: (index: number) => void;
}

/**
 * Which rows of a long list lie in the window, with a few on either side. Only those are on the page, and the one that
 * the keyboard is on, wherever it is: without it the focus would be lost, and Tab would find no way into the list.
 *
 * The virtualizer is one object that changes inside, which the React Compiler cannot see. It therefore leaves this
 * function alone, and what comes out are plain values that are new when something changed.
 */
export function useRowsInView({
  count,
  rowHeight,
  offset,
  keep,
  keyOf,
}: {
  readonly count: number;
  readonly rowHeight: number;
  /** Where the list begins on the page, in pixels from the top. */
  readonly offset: number;
  /** The row that never leaves the page; -1 when there is none. */
  readonly keep: number;
  readonly keyOf: (index: number) => string;
}): RowsInView {
  'use no memo';
  const virtualizer = useWindowVirtualizer({
    count,
    estimateSize: () => rowHeight,
    getItemKey: keyOf,
    overscan: 12,
    rangeExtractor: (range) => {
      const inView = defaultRangeExtractor(range);
      if (keep < 0 || keep >= count || inView.includes(keep)) return inView;
      return [...inView, keep].sort((a, b) => a - b);
    },
    scrollMargin: offset,
    // room for the bars at the top and bottom of the window, so a row that gets the focus is not under one
    scrollPaddingStart: 120,
    scrollPaddingEnd: 120,
    useFlushSync: false,
  });
  const items = virtualizer.getVirtualItems();
  const last = items.at(-1);
  return {
    rows: items.map(({ index, key, start }, place) => ({
      index,
      key: String(key),
      gap: start - (items[place - 1]?.end ?? offset),
    })),
    after: last ? virtualizer.getTotalSize() - (last.end - offset) : 0,
    measure: virtualizer.measureElement,
    scrollTo: (index) => {
      virtualizer.scrollToIndex(index);
    },
  };
}
