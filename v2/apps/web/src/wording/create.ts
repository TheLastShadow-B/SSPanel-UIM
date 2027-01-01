import { createContext, use, type Context } from 'react';
import type { ComponentWording } from '../components/wording.ts';

/** Every app has its own words; these are the parts that the shared code reads. */
export interface AppWording {
  readonly components: ComponentWording;
  readonly shell: ShellWording;
}

export interface ShellWording {
  readonly skip: string;
  readonly menu: string;
  readonly openMenu: string;
  readonly account: string;
  readonly signOut: string;
  readonly signingOut: string;
  /** The first half of the sentence when signing out failed. Why follows. */
  readonly notSignedOut: string;
  /** Before the words that the operator wrote about a ban. */
  readonly banReason: (reason: string) => string;
  readonly onlyOperators: string;
  readonly goTo: (app: string) => string;
  readonly noPage: string;
  readonly pageFailed: string;
}

/**
 * The words of one app, for its pages. The type comes from the Chinese words, so another language is a second object
 * of that type, and one that lacks a text does not compile.
 */
export function createWording<Wording extends AppWording>(): {
  readonly WordingContext: Context<Wording | null>;
  readonly useWording: () => Wording;
} {
  const WordingContext = createContext<Wording | null>(null);
  return {
    WordingContext,
    useWording: () => {
      const wording = use(WordingContext);
      if (!wording) throw new Error('the app has not been given its wording');
      return wording;
    },
  };
}
