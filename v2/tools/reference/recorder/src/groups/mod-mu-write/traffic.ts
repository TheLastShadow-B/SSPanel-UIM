import { moment } from '@panel/dataset';
import type { Dataset } from '@panel/db/tools';
import { report, rowsOf, type Case, type CaseFile, type Json } from '../../case.ts';
import { kinds } from '../nodes.ts';
import { wrongRequests } from './reports.ts';

const path = '/users/traffic';
const send = (node: number | string, data: Json): NonNullable<Case['request']> =>
  report(path, `node_id=${node}`, { data });
/** For numbers whose way of writing matters: JSON.stringify would write them in its own way. */
const written = (data: string): NonNullable<Case['request']> =>
  report(path, 'node_id=7', Buffer.from(`{"data":${data}}`));
const one = { user_id: 2, u: 1000, d: 2000 };

const log = { settings: { traffic_log: '1' } };
/** The first second of an hour of the day of the dataset, in Shanghai. */
const midnight = moment - 9.5 * 3600;

/** Values for one of the numbers of an entry, each as JSON. */
const values: readonly (readonly [name: string, about: string, value: string, shows?: string])[] = [
  ['text', 'a number as text', '"1000"', 'body-numbers-as-text'],
  ['text-fraction', 'a number with decimals as text', '"1.5"', 'body-numbers-as-text'],
  ['text-power', 'a number with an exponent as text', '"1e3"', 'body-numbers-as-text'],
  ['text-space-before', 'a number after a space, as text', '" 7"', 'body-numbers-as-text'],
  ['text-space-after', 'a number before a space, as text', '"7 "', 'body-numbers-as-text'],
  ['text-more', 'a number and then letters, as text', '"7abc"', 'body-numbers-as-text'],
  ['text-word', 'a word', '"abc"', 'body-numbers-as-text'],
  ['text-empty', 'an empty text', '""', 'body-numbers-as-text'],
  ['fraction', 'a number with decimals', '1.5', 'body-fractions'],
  ['fraction-small', 'less than half', '0.4', 'body-fractions'],
  ['fraction-half', 'exactly half', '0.5', 'body-fractions'],
  ['fraction-whole', 'a whole number with a decimal point', '1000.0', 'body-fractions'],
  ['power', 'a number with an exponent', '1e3', 'body-fractions'],
  ['negative', 'a negative number that leaves something', '-1000', 'body-negative'],
  ['negative-too-much', 'a negative number that is more than there is', '-99999999999999', 'body-negative'],
  ['zero', 'nothing', '0'],
  ['null', 'null', 'null', 'body-other-shape'],
  ['true', 'true', 'true', 'body-other-shape'],
  ['false', 'false', 'false', 'body-other-shape'],
  ['list', 'a list', '[1]', 'body-other-shape'],
  ['map', 'a map', '{"a":1}', 'body-other-shape'],
  ['digits-15', '15 digits', '123456789012345'],
  ['digits-16', '16 digits', '1234567890123457'],
  ['largest', 'the largest number of PHP', '9223372036854775807'],
  ['larger', 'one more than that', '9223372036854775808'],
  ['huge', 'more than the database can hold', '1e30'],
];

const users: readonly (readonly [name: string, about: string, value: string, shows?: string])[] = [
  ['text', 'the number as text', '"2"', 'body-numbers-as-text'],
  ['text-more', 'the number and then letters', '"2abc"', 'body-numbers-as-text'],
  ['text-word', 'a word', '"abc"', 'body-numbers-as-text'],
  ['text-empty', 'an empty text', '""', 'body-numbers-as-text'],
  ['fraction-whole', 'a whole number with a decimal point', '2.0', 'body-fractions'],
  ['fraction', 'a number with decimals', '2.5', 'body-fractions'],
  ['zero', 'the number 0', '0'],
  ['negative', 'a negative number', '-2', 'body-negative'],
  ['null', 'null', 'null', 'body-other-shape'],
  ['true', 'true', 'true', 'body-other-shape'],
  ['list', 'a list', '[2]', 'body-other-shape'],
  ['list-of-two', 'a list of two', '[2,3]', 'body-other-shape'],
  ['map', 'a map', '{"id":2}', 'body-other-shape'],
  ['missing', 'a customer who is not there', '999', 'body-unknown-customer'],
];

/** Every customer of the dataset, except those whose traffic is so large that nothing more fits. */
const customersWithRoom = (dataset: Dataset): readonly number[] =>
  rowsOf(dataset, 'user')
    .map((row) => Number(row['id']))
    .filter((id) => id < 24 || id > 27);

const trafficCases = (
  dataset: Dataset,
  withRoom = customersWithRoom(dataset),
  seeded = withRoom.filter((id) => id > 300),
): readonly Case[] => [
  ...wrongRequests({ name: 'request', path, entry: one }),

  ...[...kinds].map(([id, kind]) => ({
    name: `kind-${id}`,
    about: `a report of node ${id}, one of each kind`,
    shows: ['route-traffic', kind, 'report-updates'],
    request: send(id, [one, { user_id: 3, u: 1, d: 0 }]),
  })),
  {
    name: 'over-bandwidth',
    about: 'a node over its bandwidth still reports',
    shows: ['node-out-of-bandwidth'],
    request: send(52, [one]),
  },
  { name: 'large-numbers', about: 'a node whose numbers are at their limits', request: send(63, [one]) },
  {
    name: 'node-overflow',
    about: 'the last byte that the bandwidth of a node can hold',
    request: send(63, [{ user_id: 2, u: 1, d: 0 }]),
  },

  ...values.map(([name, about, value, show]) => ({
    name: `upload-${name}`,
    about: `the upload is ${about}`,
    shows: show === undefined ? [] : [show],
    request: written(`[{"user_id":2,"u":${value},"d":7}]`),
  })),
  ...values.slice(0, 13).map(([name, about, value, show]) => ({
    name: `download-${name}`,
    about: `the download is ${about}`,
    shows: show === undefined ? [] : [show],
    request: written(`[{"user_id":2,"u":7,"d":${value}}]`),
  })),
  ...users.map(([name, about, value, show]) => ({
    name: `customer-${name}`,
    about: `user_id is ${about}`,
    shows: show === undefined ? [] : [show],
    request: written(`[{"user_id":${value},"u":10,"d":20}]`),
  })),
  {
    name: 'no-upload',
    about: 'the upload is not there',
    shows: ['body-other-shape'],
    request: send(7, [{ user_id: 2, d: 5 }]),
  },
  {
    name: 'no-download',
    about: 'the download is not there',
    shows: ['body-other-shape'],
    request: send(7, [{ user_id: 2, u: 5 }]),
  },
  {
    name: 'no-customer',
    about: 'the customer is not there: only the node is charged',
    shows: ['body-other-shape'],
    request: send(7, [{ u: 5, d: 5 }]),
  },
  { name: 'more-keys', about: 'keys that nobody knows', request: send(7, [{ ...one, is_admin: 1, extra: [1] }]) },

  {
    name: 'same-customer-twice',
    about: 'the same customer twice in one report',
    shows: ['body-same-customer-twice', 'report-updates'],
    request: send(7, [one, { user_id: 2, u: 5, d: 6 }]),
  },
  {
    name: 'unknown-in-the-middle',
    about: 'the second of three customers is not there: the first was charged already',
    shows: ['body-unknown-customer'],
    request: send(7, [one, { user_id: 999, u: 1, d: 1 }, { user_id: 3, u: 1, d: 1 }]),
  },
  {
    name: 'every-kind-of-customer',
    about: 'customers who are banned, expired, out of traffic, administrators, or at the limits of their numbers',
    shows: ['customer-banned', 'customer-expired', 'customer-out-of-traffic', 'customer-administrator'],
    request: send(
      7,
      [1, 5, 6, 7, 13, 14, 15, 16, 17, 28, 31, 42].map((user_id) => ({ user_id, u: 1, d: 1 })),
    ),
  },
  ...[24, 25, 26, 27].map((id) => ({
    name: `customer-${id}`,
    about: `customer ${id}, whose numbers are large`,
    request: send(7, [{ user_id: id, u: 1, d: 1 }]),
  })),
  {
    name: '500-entries',
    about: '500 entries: every customer of the dataset in turn',
    shows: ['body-500-entries', 'body-same-customer-twice'],
    request: send(
      72,
      Array.from({ length: 500 }, (_, index) => ({
        user_id: withRoom[index % withRoom.length] ?? 0,
        u: index + 1,
        d: (index * 7919) % 100_003,
      })),
    ),
  },

  ...(
    [
      [71, 'rate 0'],
      [72, 'rate 0.5'],
      [73, 'rate 1.33'],
      [74, 'rate 999.99'],
    ] as const
  ).map(([id, about]) => ({
    name: `rate-${id}`,
    about: `${about}, with numbers that do not divide evenly`,
    shows: id === 71 ? [] : ['rate-with-decimals'],
    request: send(id, [{ user_id: 2, u: 1001, d: 3 }]),
  })),
  ...rowsOf(dataset, 'node')
    .filter((node) => Number(node['id']) > 200)
    .map((node, index) => ({
      name: `rate-${node['id'] ?? ''}`,
      about: 'a node made from the seed, with customers made from the seed',
      shows: node['type'] === '0' ? ['node-hidden'] : [],
      request: send(node['id'] ?? '', [
        { user_id: 2, u: 123_457, d: 7_654_321 },
        // each node has two of them, so that every one of them is in a report
        ...seeded.slice(index * 2, index * 2 + 2).map((user_id) => ({ user_id, u: 7_654_321, d: 123_457 })),
      ]),
    })),

  // the log of each hour
  {
    name: 'log-first',
    about: 'the log is on: the first report of a day adds a row',
    shows: ['report-inserts'],
    ...log,
    request: send(73, [one]),
  },
  {
    name: 'log-second',
    about: 'the second report changes it',
    shows: ['report-updates'],
    follows: true,
    // not in the same second, where the new panel takes it for the first one sent again
    clock: moment + 60,
    request: send(73, [one]),
  },
  {
    name: 'log-next-hour',
    about: 'an hour later the next number changes',
    shows: ['report-updates'],
    follows: true,
    clock: moment + 3600,
    request: send(73, [one]),
  },
  {
    name: 'log-next-day',
    about: 'after midnight there is another row',
    shows: ['report-inserts'],
    follows: true,
    clock: midnight + 86_400,
    request: send(73, [one]),
  },
  {
    name: 'log-utc',
    about: 'the log follows the zone',
    shows: ['zone-utc'],
    ...log,
    zone: 'UTC',
    request: send(73, [one]),
  },
  {
    name: 'log-utc-other-day',
    about: 'in UTC it is still the day before',
    shows: ['zone-utc'],
    ...log,
    zone: 'UTC',
    clock: midnight + 60,
    request: send(73, [{ ...one, user_id: 61 }]),
  },
  {
    name: 'log-same-customer-twice',
    about: 'the log, the same customer twice',
    shows: ['body-same-customer-twice'],
    ...log,
    request: send(7, [one, one]),
  },
  {
    name: 'log-no-customer',
    about: 'the log, no customer: it is written for the customer 0',
    ...log,
    request: send(7, [{ u: 5, d: 5 }]),
  },
  {
    name: 'log-unknown-customer',
    about: 'the log, a customer who is not there',
    shows: ['body-unknown-customer'],
    ...log,
    request: send(7, [{ user_id: 999, u: 5, d: 5 }]),
  },
  {
    name: 'log-fraction',
    about: 'the log, numbers with decimals',
    shows: ['body-fractions'],
    ...log,
    request: send(7, [{ user_id: 2, u: 1.6, d: 1.3 }]),
  },
  {
    name: 'log-text',
    about: 'the log, numbers as text',
    shows: ['body-numbers-as-text'],
    ...log,
    request: send(7, [{ user_id: '2', u: '5', d: '6' }]),
  },
  ...[61, 62, 63, 64, 65, 66, 67].map((id) => ({
    name: `log-customer-${id}`,
    about: `the log, customer ${id}, for whom something is written there already`,
    ...log,
    request: send(7, [{ user_id: id, u: 5, d: 6 }]),
  })),
];

export const traffic: CaseFile = { name: 'traffic', cases: (dataset) => trafficCases(dataset) };

const hourly = (name: string, node: number, about: string, shows: string, zone?: 'UTC'): readonly Case[] =>
  Array.from({ length: 24 }, (_, hour) => ({
    name: `${name}-${String(hour).padStart(2, '0')}`,
    about: `${about}, hour ${hour}`,
    shows: [shows, `hour-${hour}`, zone === undefined ? 'zone-shanghai' : 'zone-utc'],
    // the hour of the zone, so that both zones have the same hours at different moments
    clock: midnight + (zone === undefined ? 0 : 8 * 3600) + hour * 3600,
    ...(zone !== undefined && { zone }),
    request: send(node, [{ user_id: 2, u: 1_000_000, d: 0 }]),
  }));

/** Without hours, at the moment of the dataset. */
const variants: readonly (readonly [id: number, about: string, hours?: readonly number[]])[] = [
  [77, 'an unknown type counts as a curve'],
  [78, 'both hours are the same'],
  [79, 'both rates are the same'],
  [80, 'the hours are the wrong way round'],
  [81, 'a rate that is too high'],
  [82, 'the settings are empty'],
  [83, 'the settings are an empty map'],
  [84, 'the settings are broken'],
  [85, 'the settings are a number'],
  [86, 'the numbers of the settings are texts'],
  [87, 'from 0 to 24'],
  [88, 'the settings are a list'],
  [89, 'the highest rate that is allowed'],
  [90, 'a rate below 0'],
  [91, 'an hour above 24'],
  [92, 'an hour below 0'],
  [93, 'the lowest rate is above the highest', [4, 9, 22, 23]],
  [94, 'hours with decimals', [4, 5, 9, 22, 23]],
];

export const dynamicRate: CaseFile = {
  name: 'dynamic-rate',
  cases: () => [
    ...hourly('curve', 75, 'the rate moves in a curve', 'dynamic-rate-curve'),
    ...hourly('line', 76, 'the rate moves in a line', 'dynamic-rate-line'),
    ...hourly('utc-curve', 75, 'the rate moves in a curve, in UTC', 'dynamic-rate-curve', 'UTC'),
    ...hourly('utc-line', 76, 'the rate moves in a line, in UTC', 'dynamic-rate-line', 'UTC'),
    {
      name: 'last-second',
      about: 'the last second of an hour',
      shows: ['dynamic-rate-curve'],
      clock: midnight + 10 * 3600 - 1,
      request: send(75, [{ user_id: 2, u: 1_000_000, d: 0 }]),
    },
    ...hourly('other-curve', 95, 'a curve between other hours', 'dynamic-rate-curve'),
    ...hourly('other-line', 96, 'a line between other hours', 'dynamic-rate-line'),
    ...variants.flatMap(([id, about, hours = [undefined]]) =>
      hours.map((hour) => ({
        name: hour === undefined ? `node-${id}` : `node-${id}-${String(hour).padStart(2, '0')}`,
        about: hour === undefined ? about : `${about}, hour ${hour}`,
        ...(hour !== undefined && { clock: midnight + hour * 3600 }),
        request: send(id, [{ user_id: 2, u: 1_000_000, d: 0 }]),
      })),
    ),
  ],
};
