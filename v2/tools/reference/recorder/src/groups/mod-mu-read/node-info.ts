import { ask, rowsOf, type CaseFile } from '../../case.ts';
import { kinds, settingsOf } from '../nodes.ts';

export const nodeInfo: CaseFile = {
  name: 'node-info',
  cases: (dataset) => [
    ...rowsOf(dataset, 'node').map((node) => {
      const id = Number(node['id']);
      const shows = [
        'route-node-info',
        kinds.get(id),
        settingsOf.get(id),
        node['type'] === '0' ? 'node-hidden' : undefined,
      ].filter((show) => show !== undefined);
      const about =
        id < 100
          ? `node ${id}, ${node['name'] ?? ''}`
          : id < 200
            ? 'a node with an odd name'
            : 'a node made from the seed';
      return { name: `node-${id}`, about, shows, request: ask(`/nodes/${id}/info`) };
    }),
    {
      name: 'node-missing',
      about: 'a node that is not there',
      shows: ['node-missing'],
      request: ask('/nodes/999/info'),
    },
    { name: 'id-0', about: 'the node 0', shows: ['node-missing'], request: ask('/nodes/0/info') },
    { name: 'id-zeros', about: 'a number after zeros', request: ask('/nodes/0001/info') },
    {
      name: 'id-too-large',
      about: 'a number that is more than PHP and the database can hold',
      shows: ['node-missing'],
      request: ask('/nodes/99999999999999999999/info'),
    },
    { name: 'id-1abc', about: 'a number and then letters', shows: ['node-id-1abc'], request: ask('/nodes/1abc/info') },
    { name: 'id-text', about: 'a word', shows: ['node-id-not-a-number'], request: ask('/nodes/abc/info') },
    {
      name: 'id-negative',
      about: 'a negative number',
      shows: ['node-id-not-a-number'],
      request: ask('/nodes/-1/info'),
    },
    { name: 'id-empty', about: 'no number', shows: ['node-id-missing'], request: ask('/nodes//info') },
    {
      name: 'app-name',
      about: 'the name of the panel has other characters',
      config: { appName: '咖啡厅 / "Café" 🐰' },
      request: ask('/nodes/1/info'),
    },
    {
      name: 'zone-utc',
      about: 'the zone changes nothing here',
      zone: 'UTC',
      shows: ['zone-utc'],
      request: ask('/nodes/1/info'),
    },
  ],
};
