/**
 * Tables that only the new panel has and writes while it answers what is recorded, each with the reason why. The old
 * panel cannot have changed anything in them, so their changes are not compared; between two recordings they are put
 * back like all others. This is the only place where that can be said, and a test refuses a table of the old panel. The
 * test server, which does exactly what is recorded, is compared in full.
 */
export const onlyNewTables: ReadonlyMap<string, string> = new Map([
  ['node_report', 'It remembers the last report of each node, so that one that is sent again does not count twice.'],
]);
