import type { Page } from 'playwright';
import type { Person } from './person.ts';
import type { World } from './world.ts';

/** The two windows that every flow is done in. */
export interface Size {
  readonly width: number;
  readonly height: number;
  readonly isPhone: boolean;
}

/** An account of the panel, and the password that belongs to it. */
export interface Account {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

/** What a flow works with. It begins with an empty browser and a panel whose accounts are those that it asks for. */
export interface Stage {
  readonly size: Size;
  readonly world: World;
  /** Another person, with another browser. */
  readonly person: () => Promise<Person>;
  readonly account: (more?: {
    /** A few letters follow it, so that no two accounts have the same. */
    readonly name?: string;
    readonly operator?: boolean;
    /** Why it is banned. An empty text is no reason. */
    readonly banned?: string;
    readonly secondStep?: boolean;
  }) => Promise<Account>;
  /** A password that belongs to nobody. Every password of a flow comes from here: afterwards it is looked for everywhere. */
  readonly password: () => string;
  /** Lets time pass, for the panel and for everybody's browser. */
  readonly pass: (minutes: number) => Promise<void>;
  /**
   * Takes a picture of what the window shows, in light and in dark, and makes sure that every word in it is Chinese,
   * but for names. The name says what is to be seen. Only for the picture the page has the Chinese letters that the
   * sample pages have: the test machine has one weight of its own, and headings would look as light as the text.
   */
  readonly picture: (page: Page, name: string) => Promise<void>;
  /** Names and units in letters of another language, which may be in the pictures from now on. */
  readonly named: (...names: readonly string[]) => void;
}

export interface Flow {
  /** What somebody does, and what comes of it, in one sentence. */
  readonly goal: string;
  /**
   * The customers' app has one page more, "/example": it reads something and has a form. For a flow about what every
   * page does, while no page of the panel does it yet.
   */
  readonly example?: true;
  readonly run: (stage: Stage) => Promise<void>;
}

/** What the file of a flow has as its default export. */
export const flow = (given: Flow): Flow => given;
