import { createContext, use } from 'react';

/** The words that components in this folder say themselves. Each app gives them once, in its own wording. */
export interface ComponentWording {
  readonly close: string;
  readonly cancel: string;
  readonly undo: string;
  readonly undone: string;
  readonly back: string;
  /** The name of a field that may stay empty. */
  readonly optional: (label: string) => string;
  readonly retry: string;
  readonly loading: string;
  /** How long ago something was. */
  readonly ago: {
    readonly seconds: (count: number) => string;
    readonly minutes: (count: number) => string;
    readonly hours: (count: number) => string;
    readonly days: (count: number) => string;
  };
  /** When something was and how long it took: see `time.ts`. */
  readonly time: {
    readonly today: string;
    readonly yesterday: string;
    readonly date: (date: { readonly month: number; readonly day: number }) => string;
    readonly year: (date: { readonly year: number }) => string;
    readonly span: (from: string, to: string) => string;
    readonly underAMinute: string;
    readonly minutes: (count: number) => string;
    readonly hours: (count: number) => string;
    readonly days: (count: number) => string;
  };
  /** The item before the open one in its list, and the one after it. */
  readonly previous: string;
  readonly next: string;
  readonly notifications: string;
  /** What went wrong, and the number under which the server wrote it down. */
  readonly requestId: (text: string, id: string) => string;
  /** The first half of the sentence for something that could not be loaded: what it is. Why follows. */
  readonly failed: (what: string) => string;
  /** What went wrong, for the person who sees it. */
  readonly problems: {
    readonly noConnection: string;
    readonly signedOut: string;
    readonly wrongPassword: string;
    /** The account needs more than its password, and that cannot be asked for yet. */
    readonly secondStep: string;
    readonly banned: string;
    readonly forbidden: string;
    /** The panel was opened under an address that is not its own. */
    readonly foreignPage: string;
    /** The page is older than the session of the browser. */
    readonly outdated: string;
    readonly notFound: string;
    readonly conflict: string;
    readonly checkFields: string;
    /** The server refuses a field that this page does not have. */
    readonly hiddenField: string;
    readonly tooMany: string;
    readonly tooOften: (minutes: number) => string;
    readonly tooBusy: string;
    /** Something that the server needs does not answer. */
    readonly unavailable: string;
    readonly server: string;
  };
  /** What is wrong with one field, where the page that it is on has no better words. */
  readonly fieldProblems: {
    readonly required: string;
    readonly tooLarge: string;
    readonly tooSmall: string;
    readonly format: string;
    readonly choice: string;
    readonly other: string;
  };
  readonly table: {
    readonly search: string;
    readonly sortBy: string;
    readonly sortDefault: string;
    readonly ascending: (column: string) => string;
    readonly descending: (column: string) => string;
    /** Said after the name of a filter: "State, late: filter". */
    readonly filter: string;
    /** The button for the filters and the order, where there is no room for them. */
    readonly filterAndSort: string;
    /** Instead of what is chosen in a filter, when that is a lot. */
    readonly chosen: (count: number) => string;
    readonly count: (shown: number) => string;
    readonly hidden: (hidden: number) => string;
    readonly clearFilters: string;
    readonly noMatch: string;
    readonly keys: string;
    readonly selectAll: string;
    readonly selectRow: (name: string) => string;
    readonly selected: (count: number) => string;
    readonly clearSelection: string;
    readonly actions: string;
    /** Begins a selection where there is no pointer that could bring up the boxes. */
    readonly select: string;
    readonly rowActions: (name: string) => string;
  };
  readonly signIn: {
    /** Above the window that asks again. */
    readonly title: string;
    readonly email: string;
    readonly noEmail: string;
    readonly longEmail: string;
    readonly password: string;
    readonly noPassword: string;
    readonly showPassword: string;
    readonly hidePassword: string;
    readonly remember: string;
    readonly submit: string;
    readonly working: string;
    readonly done: string;
    /** The session has ended, before the button that asks to sign in again. */
    readonly over: string;
    readonly again: string;
    /** A change was given up, because its page had been left when somebody signed in again. */
    readonly leftBehind: string;
  };
}

const Context = createContext<ComponentWording | null>(null);
export const ComponentWordingProvider = Context;

export function useComponentWording(): ComponentWording {
  const wording = use(Context);
  if (!wording) throw new Error('the app has not given the components their wording');
  return wording;
}
