import type { Feature } from '../routing/feature.ts';
import { faults } from './faults/index.ts';
import { health } from './health/index.ts';
import { nodeApi } from './node-api/index.ts';
import { nodes } from './nodes/index.ts';
import { session } from './session/index.ts';
import { subscription } from './subscription/index.ts';

/** Everything the server can do: one folder and one line for each feature. */
export const features: readonly Feature[] = [faults, health, nodeApi, nodes, session, subscription];
