import { useEffect, useState } from 'react';

/** Long enough to be read out. Later on nobody should come across it: it may not be true any more. */
const staysFor = 10_000;

/** What is said about the last change, and where. */
export interface News {
  readonly text: string;
  /** It came while an item was open. An item that covers the page takes everything else from a screen reader. */
  readonly isInItem: boolean;
}

/**
 * What a page says by itself when an answer comes. `at` is the time of the answer. With the first one nothing has changed
 * yet, so its text is only for what has to be known at once; and what was known from an earlier visit is not said. Each
 * text is said once and in one place: opening or closing an item says nothing again.
 */
export function useNews(at: number | undefined, text: string, isInItem: boolean): News {
  const [said, setSaid] = useState({ at, text: '', isInItem });
  if (said.at !== at) setSaid({ at, text, isInItem });
  useEffect(() => {
    if (said.text === '') return;
    const timer = setTimeout(() => {
      setSaid((now) => ({ ...now, text: '' }));
    }, staysFor);
    return () => {
      clearTimeout(timer);
    };
  }, [said]);
  return said;
}

/**
 * Reads the news out, to people who hear the page, and shows nothing: whoever sees the page sees the change itself. It
 * has to be there before the news are, so put one on the page and one into the open item.
 */
export const NewsReader = ({ text }: { readonly text: string }) => (
  <p role="status" className="sr-only">
    {text}
  </p>
);
