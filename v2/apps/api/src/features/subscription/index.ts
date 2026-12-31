import type { Feature } from '../../routing/feature.ts';
import type { Format } from './format.ts';
import { clash } from './formats/clash.ts';
import { stash } from './formats/stash.ts';
import { subscriptionMount } from './mount.ts';

/** One line for each format that an app can ask for. What is not here is refused like a wrong token. */
const formats: readonly Format[] = [clash, stash];

/** What the customers' apps fetch: /sub. */
export const subscription: Feature = { name: 'subscription', raw: [subscriptionMount(formats)] };
