import { customerOf, fromSeedCount, fromSeedFirst } from '@panel/dataset';
import { subscribe, type Case, type CaseFile, type Json } from '../../case.ts';
import { smallProfile, themeNamed } from '../../subscriptions.ts';

const nobody = customerOf(themeNamed('no-node'));
const profile = smallProfile('clash');

const names: readonly (readonly [name: string, about: string, appName: Json])[] = [
  ['quotes', 'quotes', 'The "best" \'panel\''],
  ['spaces', 'spaces', ' A panel  of ours '],
  ['chinese', 'Chinese', '示例面板'],
  ['emoji', 'an emoji and an accent', '🐰 Café'],
  ['signs', 'signs that mean something in a header', 'a;b,c=d\\e/f:g%20h*i'],
  ['mixed', 'quotes, spaces and Chinese', '示例 "面板" 100%'],
  ['empty', 'nothing', ''],
  ['long', '300 characters', '长'.repeat(300)],
];
const of = (name: string, about: string, config: Case['config'], format: 'clash' | 'surge', shows: string): Case => ({
  name,
  about,
  shows: [shows],
  config: { ...(format === 'clash' && profile), ...config },
  request: subscribe(nobody, format),
});

const panel: readonly Case[] = [
  ...names.map(([name, about, appName]) =>
    of(`name-${name}`, `the name of the panel has ${about}`, { appName }, 'clash', `sub-panel-name-${name}`),
  ),
  of(
    'name-mixed-surge',
    'the same headers in another format',
    { appName: '示例 "面板" 100%' },
    'surge',
    'sub-panel-name-mixed',
  ),
  of('page', 'another address of the panel', { baseUrl: 'https://www.example.com/panel/' }, 'clash', 'sub-panel-page'),
  of(
    'page-surge',
    'another address of the panel, which does not stand in the profile of Surge',
    { baseUrl: 'https://www.example.com' },
    'surge',
    'sub-panel-page',
  ),
];

/** What the customer has used and until when they paid. Those written by hand have one node, and get it in any case. */
const customer = (number: number, name: string, about: string, shows: readonly string[]): readonly Case[] => {
  const made: Case = {
    name,
    about,
    shows: [...shows, 'zone-shanghai'],
    config: profile,
    request: subscribe(number, 'clash'),
  };
  return [
    made,
    { ...made, name: `${name}-utc`, about: `${about}, in UTC`, shows: [...shows, 'zone-utc'], zone: 'UTC' },
  ];
};
const expires = 'sub-expire-extremes';
const customers: readonly Case[] = [
  ...customer(21_060, 'expire-never-paid', 'a customer who never paid', ['sub-customer-expired', expires]),
  ...customer(21_061, 'expire-yesterday', 'a customer who expired yesterday', ['sub-customer-expired']),
  ...customer(21_062, 'expire-now', 'a customer who expires this very second in Shanghai', [
    'sub-customer-expires-now',
  ]),
  ...customer(21_063, 'expire-now-in-utc', 'a customer who expires this very second in UTC', [
    'sub-customer-expires-now',
  ]),
  ...customer(21_064, 'expire-unix-utc', 'the first second of Unix in UTC', [expires]),
  ...customer(21_065, 'expire-unix-shanghai', 'the first second of Unix in Shanghai', [expires]),
  ...customer(21_066, 'expire-32-bits', 'a second after what fits into 32 bits', [expires]),
  ...customer(21_067, 'expire-last-day', 'the last second of the database', [expires]),
  ...customer(21_068, 'expire-first-day', 'the first second of the database', [expires]),
  ...customer(21_069, 'expire-leap-day', '29 February', [expires]),
  ...customer(21_070, 'expire-summer', 'a day in a summer time of Shanghai', [expires]),
  ...customer(21_071, 'expire-hour-left-out', 'an hour that Shanghai left out', [expires]),
  ...customer(21_072, 'expire-hour-twice', 'an hour that Shanghai had twice', [expires]),
  ...customer(21_073, 'expire-before-zones', 'a day before there were time zones', [expires]),
  ...customer(21_074, 'expire-day-0', 'the day 0 of the database, which is no day', [expires]),
  ...[
    [21_080, 'traffic-used-up', 'more traffic used than allowed', 'sub-customer-out-of-traffic'],
    [21_081, 'traffic-exactly', 'exactly as much traffic used as allowed', 'sub-customer-at-traffic'],
    [21_082, 'traffic-nothing', 'no traffic at all', 'sub-customer-at-traffic'],
    [21_083, 'traffic-largest-of-php', 'the largest numbers of PHP', 'sub-traffic-largest'],
    [21_084, 'traffic-larger-than-php', 'one more than the largest numbers of PHP', 'sub-traffic-largest'],
    [21_085, 'traffic-largest', 'the largest numbers of the database', 'sub-traffic-largest'],
    [21_086, 'traffic-exact', 'numbers that a fraction cannot hold exactly', 'sub-traffic-largest'],
    [21_087, 'expired-and-used-up', 'expired and out of traffic', 'sub-customer-expired'],
  ].map(([number = 0, name = '', about = '', shows = '']): Case => ({
    name: String(name),
    about: String(about),
    shows: [String(shows)],
    config: profile,
    request: subscribe(Number(number), 'clash'),
  })),
  ...Array.from({ length: fromSeedCount }, (_, index) =>
    customer(fromSeedFirst + index, `seed-${index + 1}`, `a customer made from the seed, number ${index + 1}`, []),
  ).flat(),
];

/** What stands around the profile. */
export const headers: CaseFile = { name: 'headers', cases: () => [...panel, ...customers] };
