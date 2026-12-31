import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from '../../lib/paths.ts';

/**
 * The fixed texts of the old panel that every subscription starts from: settings for the customers' apps, with
 * addresses of public DNS services and names of rule lists. They are public in this repository already, and none of
 * them belongs to a customer, a node or a machine of ours. A recording has to hold them, because it says byte for
 * byte what an app gets. So below v2/recordings, and nowhere else, an address or a name may stand that stands exactly
 * so in one of these files. Which ones those are is read from the files each time; there is no list kept by hand.
 */
export const oldTexts = [
  'config/appprofile.php',
  'config/clash-verge.php',
  'config/cmfa.php',
  'config/hako.php',
  'src/Services/Subscribe/Surge.php',
] as const;

/** Throws when one is missing, so that the check fails and does not go by less than it should. */
export const readOldTexts = (repository = root): string =>
  oldTexts.map((file) => readFileSync(resolve(repository, file), 'utf8')).join('\n');

export const isRecording = (file: string): boolean => file.startsWith('v2/recordings/');
