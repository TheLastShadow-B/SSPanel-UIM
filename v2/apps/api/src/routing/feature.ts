import type { RawMount } from './raw.ts';
import type { Route } from './route.ts';

/** One folder in features/, and one line in features/index.ts. */
export interface Feature {
  /** The same as its folder. */
  readonly name: string;
  readonly routes?: readonly Route[];
  /** Addresses whose answers are not those of the API, such as /mod_mu and /sub. */
  readonly raw?: readonly RawMount[];
}
