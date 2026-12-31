import { ask, type CaseFile } from '../../case.ts';

export const ping: CaseFile = {
  name: 'ping',
  cases: () => [
    {
      name: 'ping',
      about: 'the answer to a node that asks whether the panel is there',
      shows: ['route-ping', 'key-right'],
      request: ask('/func/ping'),
    },
  ],
};
