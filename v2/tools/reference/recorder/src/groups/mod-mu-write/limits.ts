import { ask, report, type CaseFile } from '../../case.ts';
import { story } from '../story.ts';

const send = report('/users/aliveip', 'node_id=7', { data: [] });

/** Reports count together with everything else that a node asks; mod_mu-read/limits has the rules themselves. */
export const limits: CaseFile = {
  name: 'limits',
  cases: () =>
    story(
      'report',
      { rate_limit_webapi_ip: 3, rate_limit_webapi: 100 },
      { shows: ['limit'], counts: true, client: '192.0.2.10' },
      [
        ['a request with GET', { request: ask('/func/ping') }],
        ['two reports, which count together with it', { times: 2, request: send }],
        ['one more report is over the limit', { request: send }],
        ['and so is a request with GET', { request: ask('/func/ping') }],
      ],
    ),
};
