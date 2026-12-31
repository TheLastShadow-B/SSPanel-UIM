import type { Feature } from '../../routing/feature.ts';
import { done } from './answer.ts';
import { nodeMount, type NodeRoute } from './mount.ts';

/** One line for each address that nodes use. */
const routes: readonly NodeRoute[] = [{ method: 'get', path: '/func/ping', handle: () => done('Pong? Pong!') }];

/** What the programs on the nodes ask for and report: /mod_mu. */
export const nodeApi: Feature = { name: 'node-api', raw: [nodeMount(routes)] };
