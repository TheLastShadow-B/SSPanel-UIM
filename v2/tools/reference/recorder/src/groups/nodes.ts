/** Which required cases a node of the dataset stands for, by its number; nodes.ts in tools/dataset describes them. */
export const kinds: ReadonlyMap<number, string> = new Map([
  [1, 'kind-0'],
  [2, 'kind-1'],
  [3, 'kind-2'],
  [4, 'kind-3'],
  [5, 'kind-11'],
  [6, 'kind-12'],
  [7, 'kind-14'],
  [8, 'kind-15'],
]);

export const settingsOf: ReadonlyMap<number, string> = new Map([
  [2, 'custom-config-empty'],
  [11, 'reality-with-options'],
  [12, 'reality-without-options'],
  [33, 'custom-config-scalar'],
  [34, 'custom-config-scalar'],
  [35, 'custom-config-scalar'],
  [36, 'custom-config-broken'],
  [37, 'custom-config-nested'],
  [38, 'custom-config-empty-parts'],
  [39, 'custom-config-numbers'],
  [40, 'custom-config-characters'],
]);

/** Values of node_id that are no plain number of a node that is there. */
export const oddNodeIds: readonly (readonly [name: string, query: string, about: string, shows?: string])[] = [
  ['no-node-id', '', 'no node_id', 'node-id-missing'],
  ['node-id-empty', 'node_id=', 'node_id without a value'],
  ['node-id-text', 'node_id=abc', 'node_id is a word', 'node-id-not-a-number'],
  ['node-id-1abc', 'node_id=1abc', 'node_id is a number and then letters', 'node-id-1abc'],
  ['node-id-fraction', 'node_id=1.5', 'node_id is a number with a fraction', 'node-id-not-a-number'],
  ['node-id-space', 'node_id=%201', 'node_id is a number after a space'],
  ['node-id-zeros', 'node_id=0001', 'node_id is a number after zeros'],
  ['node-id-0', 'node_id=0', 'node_id is 0'],
  ['node-id-negative', 'node_id=-1', 'node_id is a negative number'],
  ['node-id-too-large', 'node_id=99999999999999999999', 'node_id is more than PHP and the database can hold'],
  ['node-id-list', 'node_id[]=1', 'node_id is a list'],
  ['node-id-twice', 'node_id=51&node_id=1', 'node_id is there twice'],
  ['node-missing', 'node_id=999', 'the node is not there', 'node-missing'],
  ['node-hidden', 'node_id=51', 'the node is hidden', 'node-hidden'],
];
