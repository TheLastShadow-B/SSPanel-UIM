import { ask, type CaseFile, type Group } from '../../case.ts';
import { padded, path } from '../mod-mu-write/probe-report.ts';

/** How long a report may be when there are many targets. The node has one of them; those of all groups count. */
const probeReport: CaseFile = {
  name: 'probe-report',
  cases: () => [
    {
      name: 'config-3',
      about: 'node 3 asks what to measure, one target; its reports in this file use the answer',
      shows: ['route-probe-config'],
      request: ask(path(3)),
    },
    {
      name: 'longest',
      about: 'as long as a report may be with 32 targets in all groups: 1024 bytes, and 1024 for each of them',
      shows: ['report-longer'],
      request: padded(33_792),
    },
    { name: 'too-long', about: 'one byte more', request: padded(33_793) },
  ],
};

export const modMuTargets: Group = { name: 'mod_mu-targets', size: 'targets', files: [probeReport] };
