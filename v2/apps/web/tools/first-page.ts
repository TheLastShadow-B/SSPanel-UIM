/** What a page asks for by itself and that does not count for its first page. All of it stands here, with its reason. */
import type { Part } from './report.ts';

const late = 'src/shell/late.tsx';

/**
 * Code that comes after the page, by the file it is made from, with what only it imports. It is excused only while
 * `askedBy` alone asks for it: as soon as the content of a page needs it too, it counts like everything else. All of it
 * together has a limit of its own, which web-build holds it to.
 */
const code: Readonly<Record<string, { readonly askedBy: string; readonly why: string }>> = {
  'src/shell/account-menu.tsx': {
    askedBy: late,
    why: 'its button is there with the page, and a press that comes too soon is not lost',
  },
  'src/shell/sign-in-window.tsx': {
    askedBy: late,
    why: 'nobody sees it; it is there early because its file is gone after an update',
  },
};

export const isExcused = ({ source, askedBy }: Part): boolean => {
  const entry = code[source];
  return entry !== undefined && askedBy.every((one) => one === entry.askedBy);
};

/** Other addresses, and how many bytes the answer may have. */
export const excusedAddresses: Readonly<Record<string, { readonly atMost: number; readonly why: string }>> = {
  '/icon.svg': { atMost: 10_000, why: 'the browser asks for it on its own, for the tab' },
  '/api/v1/session': { atMost: 4000, why: 'it says who is signed in, and is no file of the app' },
};
