import { resolve } from 'node:path';
import { readPlaces } from './panel/places.ts';
import type { Subject } from './replay.ts';

/**
 * The server of apps/api, as a program of its own. Its start for development is the delivered program with a clock that
 * a file moves. Nothing in the new panel runs jobs yet; whoever builds that names its program here.
 */
export const newPanel = (): Subject => ({
  title: 'the new panel',
  isNewPanel: true,
  server: resolve(import.meta.dirname, '../../../apps/api/dev/main.ts'),
  places: readPlaces(),
});
