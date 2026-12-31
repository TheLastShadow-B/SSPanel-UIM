import { ask, type CaseFile } from '../../case.ts';

export const ping: CaseFile = {
  name: 'ping',
  cases: () => [
    {
      name: 'ping',
      about: 'a node asks whether the panel is there',
      shows: ['route-ping', 'key-right'],
      request: ask('/func/ping'),
    },
  ],
};

export const detectRules: CaseFile = {
  name: 'detect-rules',
  cases: () => [
    {
      name: 'all',
      about: 'what customers may not do over a node',
      shows: ['route-detect-rules'],
      request: ask('/func/detect_rules'),
    },
  ],
};

const probes: readonly (readonly [id: number, about: string, shows?: readonly string[]])[] = [
  [1, 'the first group', ['probe-groups']],
  [2, 'measuring is switched off'],
  [3, 'the second group, another threshold', ['probe-groups']],
  [4, 'a group without targets', ['probe-groups']],
  [5, 'a group with 13 targets, which takes two minutes', ['probe-groups']],
  [8, 'a group that is not there', ['probe-groups']],
  [9, 'a node that is no longer there', ['node-missing']],
  [11, 'a node that was never set up for it'],
  [51, 'a hidden node', ['node-hidden']],
  [68, 'a type that nobody knows', ['type-unknown']],
  [999, 'a node that is not there', ['node-missing']],
];

export const probeConfig: CaseFile = {
  name: 'probe-config',
  cases: () => [
    ...probes.map(([id, about, shows = []]) => ({
      name: `node-${id}`,
      about: `node ${id}: ${about}`,
      shows: ['route-probe-config', ...shows],
      request: ask(`/nodes/${id}/tcp-probe`),
    })),
    { name: 'id-zeros', about: 'a number after zeros', request: ask('/nodes/0001/tcp-probe') },
    {
      name: 'id-too-large',
      about: 'a number that is more than PHP and the database can hold',
      request: ask('/nodes/99999999999999999999/tcp-probe'),
    },
    {
      name: 'id-1abc',
      about: 'a number and then letters',
      shows: ['node-id-1abc'],
      request: ask('/nodes/1abc/tcp-probe'),
    },
  ],
};
