import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from '../../lib/paths.ts';

/**
 * The fixed texts of the old panel that every subscription starts from: settings for the customers' apps, with
 * addresses of public DNS services and names of rule lists. They are public in this repository already, and none of
 * them belongs to a customer, a node or a machine of ours. A recording has to hold them, because it says byte for
 * byte what an app gets, and so do the profiles that the new panel ships, because it answers with them. So in these two
 * folders, and nowhere else, an address or a name may stand that stands exactly so in one of these files. Which ones
 * those are is read from the files each time; there is no list kept by hand.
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

/** The recordings, and the folder of the shipped profiles, which holds nothing but these texts: no code, no test data. */
const folders = ['v2/recordings/', 'v2/apps/api/src/features/subscription/profiles/'];

export const mayHoldOldTexts = (file: string): boolean => folders.some((folder) => file.startsWith(folder));
