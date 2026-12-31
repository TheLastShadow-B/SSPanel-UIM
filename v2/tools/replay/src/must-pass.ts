/**
 * The recordings that the new panel has to answer as the old one did: `panel check` replays them, and is red when one
 * of them is different. One line for each group, or part of a group, in the way `panel check recordings <name>` takes
 * it. The task that builds a group adds its line.
 */
export const mustPass: readonly string[] = [
  'mod_mu-read',
  'sub-surge',
  'sub-request/access/off-surge',
  'sub-request/access/surge-',
  'sub-request/credentials/surge-',
  'sub-request/headers/name-mixed-surge',
  'sub-request/headers/page-surge',
  'sub-request/log/format-surge',
];
