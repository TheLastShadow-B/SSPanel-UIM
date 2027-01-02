declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Where the list stands that this item was opened from. Going back from it leads there. */
    place?: string;
  }
}

/**
 * Under which name the browser remembers how far a page was scrolled. An item that is open beside its list has the place
 * of that list: the list is the same page, and may be scrolled while the item is open.
 */
export const scrollKeyOf = ({
  href,
  state,
}: {
  readonly href: string;
  readonly state: { readonly place?: string; readonly __TSR_key?: string };
}): string => state.place ?? state.__TSR_key ?? href;
