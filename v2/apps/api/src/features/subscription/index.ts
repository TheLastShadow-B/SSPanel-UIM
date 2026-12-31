import type { Feature } from '../../routing/feature.ts';
import type { Format } from './format.ts';
import { calshHako } from './formats/calsh-hako.ts';
import { clash } from './formats/clash.ts';
import { cmfa } from './formats/cmfa.ts';
import { stash } from './formats/stash.ts';
import { surge } from './formats/surge.ts';
import { subscriptionMount } from './mount.ts';

/** One line for each format that an app can ask for. What is not here is refused like a wrong token. */
const formats: readonly Format[] = [clash, cmfa, calshHako, stash, surge];

/** What the customers' apps fetch: /sub. */
export const subscription: Feature = { name: 'subscription', raw: [subscriptionMount(formats)] };
