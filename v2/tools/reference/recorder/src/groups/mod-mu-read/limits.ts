import { moment } from '@panel/dataset';
import { ask, key, report, request, subscribe, type Case, type CaseFile } from '../../case.ts';
import { story as storyOf } from '../story.ts';

// Both addresses are those of a node, so what is refused here is refused by a limit or for what the story says.
const [here, there] = ['192.0.2.10', '2001:db8::10'];
const onlyAddress = { rate_limit_webapi_ip: 3, rate_limit_webapi: 100 };
const onlyKey = { rate_limit_webapi_ip: 100, rate_limit_webapi: 3 };

const every = { shows: ['limit'], counts: true, client: here } as const;
const story = (name: string, config: Case['config'], parts: Parameters<typeof storyOf>[3]): readonly Case[] =>
  storyOf(name, config, every, parts);

const ping = ask('/func/ping');
const withKey = (given: string): NonNullable<Case['request']> => request('GET', `/mod_mu/func/ping?key=${given}`);

/** The two limits of a minute, and what counts towards each. v2/docs/recordings.md has the rules in words. */
export const limits: CaseFile = {
  name: 'limits',
  cases: () => [
    ...story('address', onlyAddress, [
      ['as many requests as an address is allowed', { times: 3, request: ping }],
      ['one more is refused, and counts for nobody', { request: ping }],
      ['with a wrong key too, and it does not count for that key', { request: withKey('wrong') }],
      ['another address has a count of its own; the key is the same', { client: there, request: ping }],
    ]),
    ...story('key', onlyKey, [
      ['as many requests as a key is allowed', { times: 3, request: ping }],
      ['one more is refused; it counts for the address and not for the key', { request: ping }],
      ['from another address it is refused as well', { client: there, request: ping }],
    ]),
    ...story('wrong-key', onlyKey, [
      [
        'a wrong key counts for the address, and for a count of that wrong key',
        { times: 3, request: withKey('wrong') },
      ],
      ['one more is refused with the same answer; it counts only for the address', { request: withKey('wrong') }],
      ['another wrong key has a count of its own', { request: withKey('other') }],
      ['the right key has lost nothing', { times: 3, request: ping }],
      ['and is then at its limit', { request: ping }],
    ]),
    ...story('key-cleaned', onlyKey, [
      [
        'a tag behind the key makes it wrong, but is taken away before it is counted: it counts for the right key',
        { times: 3, request: withKey(`${key}%3Cscript%3E`) },
      ],
      ['so the right key is at its limit', { request: ping }],
    ]),
    ...story('not-counted', onlyAddress, [
      ['a request without a key does not count', { times: 5, request: request('GET', '/mod_mu/func/ping') }],
      ['nor does one for an address that is not there', { times: 5, request: ask('/func/pong') }],
      ['nor one with a method that is not allowed', { times: 5, request: report('/func/ping', '', '') }],
      [
        'nor one for a subscription, which has limits of its own',
        { times: 5, request: subscribe('canary-sub-token-0', 'clash') },
      ],
      ['so as many as an address is allowed come through', { times: 3, request: ping }],
    ]),
    ...story('counted', onlyAddress, [
      ['a request with HEAD counts', { request: request('HEAD', `/mod_mu/func/ping?key=${key}`) }],
      [
        'one to another route counts together with it, though there is no such node',
        { request: ask('/nodes/999/info') },
      ],
      ['a report counts as well', { request: report('/users/aliveip', 'node_id=7', { data: [] }) }],
      ['so this one is over the limit', { request: ping }],
    ]),
    ...story('other-host', onlyAddress, [
      [
        'a request to another Host counts, and is refused',
        { times: 3, request: ask('/func/ping', '', { Host: 'other.example.com' }) },
      ],
      ['so the right one is refused after them', { request: ping }],
    ]),
    ...story('unknown-address', onlyAddress, [
      [
        'a request from an address that no node has counts, and is refused because of the address',
        { times: 3, client: '192.0.2.99', request: ping },
      ],
      ['one more is refused because of the limit', { client: '192.0.2.99', request: ping }],
    ]),
    ...story('switched-off', { ...onlyAddress, webAPI: false }, [
      ['a request counts while the interface is switched off', { times: 3, request: ping }],
    ]),
    ...story('zero', { rate_limit_webapi_ip: 0, rate_limit_webapi: 0 }, [
      ['both limits are 0: nothing comes through', { request: ping }],
    ]),
  ],
};

/** The end of the minute. The clock goes on with the real time here, because the counters live by the real time. */
export const limitWindow: CaseFile = {
  name: 'limit-window',
  cases: () => [
    ...story('minute', { rate_limit_webapi_ip: 2, rate_limit_webapi: 100 }, [
      ['the minute begins with the first request that is counted', { request: ping }],
      [
        '30 seconds later: the second, which does not make the minute longer',
        { waits: 30, clock: moment + 30, request: ping },
      ],
      ['another address, whose minute begins only now', { client: there, clock: moment + 30, request: ping }],
      [
        'after 45 seconds: over the limit, which does not make the minute longer either',
        { waits: 15, clock: moment + 45, request: ping },
      ],
      [
        'after 61 seconds: both are forgotten at once, also the one of 31 seconds ago, and two are allowed again',
        { waits: 16, clock: moment + 61, times: 2, request: ping },
      ],
      ['one more is over the limit', { clock: moment + 61, request: ping }],
      [
        'the other address still has its request of 31 seconds ago',
        { client: there, clock: moment + 61, request: ping },
      ],
    ]),
  ],
};
