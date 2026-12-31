import { moment } from '@panel/dataset';
import { subscribe, type CaseFile, type Group } from '../../case.ts';
import { smallProfile } from '../../subscriptions.ts';
import { story } from '../story.ts';

const [here, there] = ['192.0.2.10', '192.0.2.11'];
/** The customer of level 0, who sees the fewest nodes. */
const ok = subscribe(19, 'clash');

/** The end of the minute, for both limits. The clock goes on with the real time, because the counters live by it. */
const limitWindow: CaseFile = {
  name: 'limit-window',
  cases: () =>
    story(
      'minute',
      { ...smallProfile('clash'), rate_limit_sub_ip: 3, rate_limit_sub: 3 },
      { shows: ['sub-limit-opens'], client: here },
      [
        ['the minute begins with the first request that is counted', { times: 2, request: ok }],
        [
          '30 seconds later: the third, which does not make the minute longer',
          { waits: 30, clock: moment + 30, request: ok },
        ],
        [
          'after 55 seconds: over the limit of the address, which does not make the minute longer either',
          { waits: 25, clock: moment + 55, request: ok },
        ],
        ['from another address: over the limit of the token', { client: there, clock: moment + 55, request: ok }],
        [
          'after 61 seconds: all are forgotten at once, also the one of 31 seconds ago, and three are allowed again',
          { waits: 6, clock: moment + 61, times: 3, request: ok },
        ],
        ['one more is over the limit', { clock: moment + 61, request: ok }],
      ],
    ),
};

/**
 * What /sub has to wait for. It starts from the data of the nodes: the replay sends side by side what starts from the
 * same data, so this minute passes together with the one of mod_mu-read/limit-window and not after it.
 */
export const subWindow: Group = { name: 'sub-window', size: 'small', files: [limitWindow] };
