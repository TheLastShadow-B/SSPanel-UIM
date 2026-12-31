import type { CaseFile, Group } from '../../case.ts';

/** How a job of the command line is recorded, with the smallest job there is as the example. */
const tool: CaseFile = {
  name: 'tool',
  cases: () => [
    {
      name: 'reset-today-bandwidth',
      about: 'the traffic of today of every customer starts again from nothing',
      job: 'Tool resetTodayBandwidth',
    },
  ],
};

export const jobs: Group = { name: 'jobs', size: 'small', files: [tool] };
