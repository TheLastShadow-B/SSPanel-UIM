import { customerOf, tokenOf } from '@panel/dataset';
import { request, subscribe, type Case, type CaseFile } from '../../case.ts';
import { smallProfile, themeNamed } from '../../subscriptions.ts';
import { story as storyOf } from '../story.ts';

const [one, other] = [customerOf(themeNamed('one-node')), customerOf(themeNamed('no-node'))];
const [here, there] = ['192.0.2.10', '192.0.2.11'];
const profile = smallProfile('clash');
const onlyAddress = { ...profile, rate_limit_sub_ip: 3, rate_limit_sub: 100 };
const onlyToken = { ...profile, rate_limit_sub_ip: 100, rate_limit_sub: 3 };

const story = (
  name: string,
  shows: string,
  config: Case['config'],
  parts: Parameters<typeof storyOf>[3],
): readonly Case[] => storyOf(name, config, { shows: [shows], client: here }, parts);

const ok = subscribe(one, 'clash');

/** The two limits of a minute, and what counts towards each. Every request of a story is sent within one minute. */
export const limits: CaseFile = {
  name: 'limits',
  cases: () => [
    ...story('usual', 'sub-limit-usual', profile, [
      ['ten requests in a minute are allowed', { times: 10, request: ok }],
      ['the eleventh is not', { request: ok }],
      ['another customer from the same address is over the limit too', { request: subscribe(other, 'clash') }],
      ['the same customer from another address is over the limit too', { client: there, request: ok }],
      ['another customer from another address is not', { client: there, request: subscribe(other, 'clash') }],
    ]),
    ...story('address', 'sub-limit-address', onlyAddress, [
      ['as many requests as an address is allowed', { times: 3, request: ok }],
      ['one more', { request: ok }],
      ['the same token from another address', { client: there, request: ok }],
      ['an address of IPv6 has a count of its own', { client: '2001:db8::10', request: ok }],
      [
        'the header X-Forwarded-For does not change who asks',
        { request: subscribe(one, 'clash', { 'X-Forwarded-For': there }) },
      ],
    ]),
    ...story('address-counts', 'sub-limit-what-counts', onlyAddress, [
      [
        'a request to another Host does not count',
        { times: 5, request: request('GET', ok.target, { headers: { Host: 'other.example.com' } }) },
      ],
      ['an unknown format does not count', { times: 5, request: subscribe(one, 'json') }],
      ['an unknown token counts', { request: subscribe('canary-sub-token-0', 'clash') }],
      ['the token of a banned customer counts', { request: subscribe(21_001, 'clash') }],
      ['another format counts', { request: subscribe(one, 'cmfa') }],
      ['so this one is over the limit', { request: ok }],
    ]),
    ...story('token', 'sub-limit-token', onlyToken, [
      ['as many requests as a token is allowed', { times: 3, request: ok }],
      ['one more', { request: ok }],
      ['the same token from another address', { client: there, request: ok }],
      ['the same token for another format', { request: subscribe(one, 'cmfa') }],
      ['another token from the same address', { request: subscribe(other, 'clash') }],
      ['the token in capitals has a count of its own', { request: subscribe(tokenOf(one).toUpperCase(), 'clash') }],
      [
        'a tag behind the token is taken away before it is counted',
        { request: subscribe(`${tokenOf(one)}%3Cscript%3E`, 'clash') },
      ],
    ]),
    ...story('token-unknown', 'sub-limit-token', onlyToken, [
      ['an unknown token is counted as well', { times: 3, request: subscribe('canary-sub-token-0', 'clash') }],
      ['one more, with the same answer', { request: subscribe('canary-sub-token-0', 'clash') }],
    ]),
    ...story('order', 'sub-limit-order', { ...profile, rate_limit_sub_ip: 2, rate_limit_sub: 3 }, [
      ['two requests use up the limit of the address', { times: 2, request: ok }],
      ['more of them are refused, and do not count for the token', { times: 4, request: ok }],
      ['so the token has one left, from another address', { client: there, request: ok }],
      ['and then none', { client: there, request: ok }],
    ]),
    ...story('token-refused', 'sub-limit-what-counts', { ...profile, rate_limit_sub_ip: 3, rate_limit_sub: 1 }, [
      ['a customer asks as often as a token is allowed', { request: ok }],
      ['twice more: refused because of the token, and both count for the address', { times: 2, request: ok }],
      ['so another customer is refused from this address', { request: subscribe(other, 'clash') }],
    ]),
    ...story('one', 'sub-limit-usual', { ...profile, rate_limit_sub_ip: 1, rate_limit_sub: 1 }, [
      ['both limits are one request', { request: ok }],
      ['the second', { request: ok }],
    ]),
    ...story('zero', 'sub-limit-zero', { ...profile, rate_limit_sub_ip: 0, rate_limit_sub: 0 }, [
      ['both limits are 0', { request: ok }],
      ['once more', { request: ok }],
    ]),
    ...story(
      'off',
      'sub-limit-off',
      { ...profile, enable_rate_limit: false, rate_limit_sub_ip: 1, rate_limit_sub: 1 },
      [['nothing is counted when enable_rate_limit is off', { times: 12, request: ok }]],
    ),
    ...story('method', 'sub-limit-what-counts', onlyAddress, [
      ['a method that is not allowed does not count', { times: 5, request: request('POST', ok.target) }],
      ['three requests with GET are allowed after it', { times: 3, request: ok }],
      ['HEAD is over the limit then as well', { request: request('HEAD', ok.target) }],
    ]),
    ...story('head', 'sub-limit-what-counts', onlyAddress, [
      ['HEAD as often as an address is allowed', { times: 3, request: request('HEAD', ok.target) }],
      ['it counts, so GET is refused after it', { request: ok }],
    ]),
    ...story('nodes', 'sub-limit-what-counts', profile, [
      ['nothing of this counts for the limits of /mod_mu', { times: 5, counts: true, request: ok }],
    ]),
  ],
};
