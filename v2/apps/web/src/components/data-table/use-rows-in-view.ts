import { useWindowVirtualizer } from '@tanstack/react-virtual';
import type { RefCallback } from 'react';

export interface RowsInView {
  readonly rows: readonly { readonly index: number; readonly key: string }[];
  /** The height of the rows left out above and below, in pixels. */
  readonly before: number;
  readonly after: number;
  readonly measure: RefCallback<Element>;
  readonly scrollTo: (index: number) => void;
}

/**
 * Which rows of a long list lie in the window, with a few on either side. Only those are on the page.
 *
 * The virtualizer is one object that changes inside, which the React Compiler cannot see. It therefore leaves this
 * function alone, and what comes out are plain values that are new when something changed.
 */
export function useRowsInView({
  count,
  rowHeight,
  offset,
  keyOf,
}: {
  readonly count: number;
  readonly rowHeight: number;
  /** Where the list begins on the page, in pixels from the top. */
  readonly offset: number;
  readonly keyOf: (index: number) => string;
}): RowsInView {
  'use no memo';
  const virtualizer = useWindowVirtualizer({
    count,
    estimateSize: () => rowHeight,
    getItemKey: keyOf,
    overscan: 12,
    scrollMargin: offset,
    // room for the bars at the top and bottom of the window, so a row that gets the focus is not under one
    scrollPaddingStart: 120,
    scrollPaddingEnd: 120,
    useFlushSync: false,
  });
  const items = virtualizer.getVirtualItems();
  const first = items[0];
  const last = items.at(-1);
  return {
    rows: items.map(({ index, key }) => ({ index, key: String(key) })),
    before: first ? first.start - offset : 0,
    after: last ? virtualizer.getTotalSize() - (last.end - offset) : 0,
    measure: virtualizer.measureElement,
    scrollTo: (index) => {
      virtualizer.scrollToIndex(index);
    },
  };
}
