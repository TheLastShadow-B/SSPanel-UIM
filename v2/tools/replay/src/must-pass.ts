/**
 * The recordings that the new panel has to answer as the old one did: `panel check` replays them, and is red when one
 * of them is different. One line for each group, or part of a group, in the way `panel check recordings <name>` takes
 * it. The task that builds a group adds its line.
 */
export const mustPass: readonly string[] = [
  'mod_mu-read',
  // the group sub-request without the recordings of stash, which is not built yet
  ...['address', 'format', 'head', 'host', 'method', 'off', 'path', 'token', 'trailing-slash'].map(
    (part) => `sub-request/access/${part}`,
  ),
  'sub-request/credentials/clash',
  'sub-request/entry-groups',
  ...['expire', 'page', 'seed', 'traffic'].map((part) => `sub-request/headers/${part}`),
  ...['chinese', 'emoji', 'empty', 'long', 'mixed', 'quotes', 'signs', 'spaces'].map(
    (part) => `sub-request/headers/name-${part}`,
  ),
  'sub-request/levels',
  'sub-request/limits',
  ...['agent', 'format-calsh-hako', 'format-cmfa', 'head', 'ipv6', 'notify', 'off', 'refused'].map(
    (part) => `sub-request/log/${part}`,
  ),
  'sub-window',
  'sub-clash/clash',
  'sub-clash/cmfa',
  'sub-clash/calsh-hako',
  'sub-surge',
  'sub-request/access/off-surge',
  'sub-request/access/surge-',
  'sub-request/credentials/surge-',
  'sub-request/headers/name-mixed-surge',
  'sub-request/headers/page-surge',
  'sub-request/log/format-surge',
];
