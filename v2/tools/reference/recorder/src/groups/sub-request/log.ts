import { customerOf, type Format } from '@panel/dataset';
import { request, subscribe, type Case, type CaseFile } from '../../case.ts';
import { smallProfile, themeNamed } from '../../subscriptions.ts';

const nobody = customerOf(themeNamed('no-node'));
const [target] = [subscribe(nobody, 'clash').target];
const profile = smallProfile('clash');
const on = { subscribe_log: '1' };
const tell = { ...on, notify_new_subscribe: '1' };
/** A header holds bytes: what is not ASCII is sent as UTF-8, one character for each byte. */
const bytes = (text: string): string => Buffer.from(text).toString('latin1');

const agent = (name: string, about: string, value: string | undefined, shows = 'sub-log-agent'): Case => ({
  name: `agent-${name}`,
  about,
  shows: [shows],
  settings: on,
  config: profile,
  request: request('GET', target, { headers: value === undefined ? {} : { 'User-Agent': value } }),
});

const agents: readonly Case[] = [
  agent('usual', 'the program that asks, as programs name themselves', 'clash-verge/v2.4.2', 'sub-log-on'),
  agent('missing', 'no User-Agent', undefined, 'sub-log-agent-empty'),
  agent('empty', 'an empty User-Agent', '', 'sub-log-agent-empty'),
  agent('chinese', 'a User-Agent in Chinese', bytes('示例客户端/1.0 🐰')),
  agent('quotes', 'a User-Agent with quotes and signs', `App "one" 'two' \\ & ; % < 3 > 2 #{}`),
  agent('no-utf-8', 'a User-Agent with bytes that are no UTF-8', 'App \xff\xfe/1.0'),
  agent('fills-the-column', 'a User-Agent as long as the column', 'a'.repeat(1024), 'sub-log-agent-long'),
  agent('too-long', 'a User-Agent one letter longer than the column', 'a'.repeat(1025), 'sub-log-agent-long'),
  agent('much-too-long', 'a User-Agent of 4,000 letters', 'a'.repeat(4000), 'sub-log-agent-long'),
  agent('chinese-long', 'a User-Agent of 1,024 letters in Chinese', bytes('长'.repeat(1024)), 'sub-log-agent-long'),
  agent('script', 'a User-Agent with a script', 'App/1.0 <script>alert(1)</script>', 'sub-log-agent-cleaned'),
  agent('tag', 'a User-Agent with a picture', 'App/1.0 <img src=x onerror=alert(1)>', 'sub-log-agent-cleaned'),
  agent(
    'link',
    'a User-Agent with a link',
    '<a href="javascript:alert(1)" onclick="x()">App</a>',
    'sub-log-agent-cleaned',
  ),
  agent(
    'encoded',
    'a User-Agent with an encoded tag',
    'App %3Cscript%3E &lt;script&gt; &#60;script&#62;',
    'sub-log-agent-cleaned',
  ),
];

const others: readonly Case[] = [
  ...(['stash', 'cmfa', 'calsh-hako', 'surge'] as const).map((format: Format) => ({
    name: `format-${format}`,
    about: `the row of a request for ${format}`,
    shows: ['sub-log-on'],
    settings: on,
    config: smallProfile(format),
    request: subscribe(nobody, format, { 'User-Agent': 'App/1.0' }),
  })),
  {
    name: 'ipv6',
    about: 'the row of a request over IPv6, an hour later and in UTC',
    shows: ['sub-log-on'],
    settings: on,
    config: profile,
    client: '2001:db8::10',
    clock: 1_772_332_200,
    zone: 'UTC',
    request: subscribe(nobody, 'clash', { 'User-Agent': 'App/1.0' }),
  },
  {
    name: 'head',
    about: 'HEAD adds a row too',
    shows: ['sub-log-on'],
    settings: on,
    config: profile,
    request: request('HEAD', target),
  },
  {
    name: 'off',
    about: 'no row when the setting is off',
    shows: ['sub-log-off'],
    config: profile,
    request: subscribe(nobody, 'clash', { 'User-Agent': 'App/1.0' }),
  },
  {
    name: 'setting-missing',
    about: 'no row either when the setting itself is not in the table',
    shows: ['sub-log-no-row'],
    settings: { subscribe_log: null },
    config: profile,
    request: subscribe(nobody, 'clash', { 'User-Agent': 'App/1.0' }),
  },
  ...(
    [
      ['token', 'an unknown token leaves no row', subscribe('canary-sub-token-0', 'clash')],
      ['banned', 'a banned customer leaves no row', subscribe(21_001, 'clash')],
      ['format', 'an unknown format leaves no row', subscribe(nobody, 'json')],
    ] as const
  ).map(([name, about, refused]) => ({
    name: `refused-${name}`,
    about,
    shows: ['sub-log-refused'],
    settings: on,
    config: profile,
    request: refused,
  })),
];

const tells = (name: string, about: string, customer: number, more: Partial<Case> = {}): Case => ({
  name: `notify-${name}`,
  about,
  shows: ['sub-notify'],
  settings: tell,
  config: profile,
  client: '192.0.2.10',
  request: subscribe(customer, 'clash', { 'User-Agent': 'App/1.0' }),
  ...more,
});
/** Tells the customer when an address asks for the first time. */
const notifications: readonly Case[] = [
  tells('first', 'the first request of an address: a mail and a row', 21_100),
  tells('second', 'the second request of the same address: a row alone', 21_100, { follows: true }),
  tells('part', 'an address that is the beginning of one that was there', 21_100, {
    follows: true,
    client: '192.0.2.1',
  }),
  tells('other', 'another address', 21_100, { follows: true, client: '192.0.2.20' }),
  tells('other-customer', 'an address that another customer had', 21_101, { follows: true, client: '192.0.2.20' }),
  tells('name', 'a panel with quotes and Chinese in its name', 21_100, {
    config: { ...profile, appName: '示例 "面板"' },
  }),
  tells('messenger', 'a customer who wants messages and has a messenger', 21_102),
  tells('messenger-again', 'the same once more', 21_102, { follows: true }),
  tells('setting-missing', 'nobody is told when the setting of the notice is not in the table', 21_100, {
    shows: ['sub-notify-no-row'],
    settings: { ...on, notify_new_subscribe: null },
  }),
  tells('without-log', 'nobody is told when the log is off', 21_100, { settings: { notify_new_subscribe: '1' } }),
];

/** The rows that a request adds. */
export const log: CaseFile = { name: 'log', cases: () => [...agents, ...others, ...notifications] };
