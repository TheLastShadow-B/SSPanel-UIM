import { createContext, use } from 'react';

/** The words that components in this folder say themselves. Each app gives them once, in its own wording. */
export interface ComponentWording {
  readonly close: string;
  readonly cancel: string;
  readonly undo: string;
  readonly undone: string;
  readonly back: string;
  readonly optional: string;
  readonly retry: string;
  readonly loading: string;
  readonly notifications: string;
  readonly requestId: (id: string) => string;
  /** What went wrong, for the person who sees it. */
  readonly problems: {
    readonly noConnection: string;
    readonly signedOut: string;
    readonly forbidden: string;
    readonly notFound: string;
    readonly conflict: string;
    readonly checkFields: string;
    readonly tooMany: string;
    readonly server: string;
  };
  readonly table: {
    readonly search: string;
    readonly sortBy: string;
    readonly sortDefault: string;
    readonly ascending: (column: string) => string;
    readonly descending: (column: string) => string;
    /** Said after the name of a filter: "State, late: filter". */
    readonly filter: string;
    readonly count: (shown: number) => string;
    readonly hidden: (hidden: number) => string;
    readonly clearFilters: string;
    readonly noMatch: string;
    readonly noMatchHelp: string;
    readonly keys: string;
    readonly selectAll: string;
    readonly selectRow: (name: string) => string;
    readonly selected: (count: number) => string;
    readonly clearSelection: string;
    readonly actions: string;
  };
  readonly signIn: {
    readonly title: string;
    readonly help: string;
    readonly account: string;
    readonly password: string;
    readonly submit: string;
    readonly done: string;
    readonly refused: string;
  };
}

const Context = createContext<ComponentWording | null>(null);
export const ComponentWordingProvider = Context;

export function useComponentWording(): ComponentWording {
  const wording = use(Context);
  if (!wording) throw new Error('the app has not given the components their wording');
  return wording;
}
