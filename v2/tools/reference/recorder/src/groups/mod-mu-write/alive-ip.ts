import { moment } from '@panel/dataset';
import { ask, report, type Case, type CaseFile, type Json } from '../../case.ts';
import { wrongRequests } from './reports.ts';

const path = '/users/aliveip';
const send = (data: Json, node = 5): NonNullable<Case['request']> => report(path, `node_id=${node}`, { data });

const addresses: readonly (readonly [name: string, about: string, ip: Json, shows?: readonly string[]])[] = [
  ['ipv4', 'IPv4', '192.0.2.60', ['online-ipv4', 'report-inserts']],
  ['ipv4-mapped', 'IPv4 in its mapped form', '::ffff:192.0.2.60', ['online-ipv4']],
  ['ipv4-mapped-numbers', 'IPv4 in its mapped form, in hexadecimal numbers', '::ffff:c000:23c', ['online-ipv4']],
  ['ipv4-zeros', 'IPv4 with zeros in front', '192.000.002.060'],
  ['ipv4-space', 'IPv4 after a space', ' 192.0.2.60'],
  ['ipv4-port', 'IPv4 with a port', '192.0.2.60:443'],
  ['ipv4-short', 'three numbers', '192.0.2'],
  ['ipv6', 'IPv6', '2001:db8::60', ['online-ipv6', 'report-inserts']],
  ['ipv6-long', 'IPv6 in full, in capitals', '2001:0DB8:0000:0000:0000:0000:0000:0060', ['online-ipv6']],
  ['ipv6-brackets', 'IPv6 in brackets', '[2001:db8::60]'],
  ['ipv6-zone', 'IPv6 with the name of a network card', 'fe80::60%eth0'],
  ['none', 'no address', ''],
  ['word', 'a word', 'abc'],
  ['number', 'a number', 3_221_226_044],
  ['null', 'null', null],
  ['true', 'true', true],
  ['list', 'a list', ['192.0.2.60']],
  ['map', 'a map', { ip: '192.0.2.60' }],
];

const users: readonly (readonly [name: string, about: string, value: string, shows?: string])[] = [
  ['text', 'the number as text', '"2"', 'body-numbers-as-text'],
  ['text-more', 'the number and then letters', '"2abc"', 'body-numbers-as-text'],
  ['text-word', 'a word', '"abc"', 'body-numbers-as-text'],
  ['fraction', 'a number with decimals', '2.7', 'body-fractions'],
  ['negative', 'a negative number', '-2', 'body-negative'],
  ['null', 'null', 'null', 'body-other-shape'],
  ['true', 'true', 'true', 'body-other-shape'],
  ['list', 'a list', '[2]', 'body-other-shape'],
  ['map', 'a map', '{"id":2}', 'body-other-shape'],
  ['missing', 'a customer who is not there', '999', 'body-unknown-customer'],
  ['largest', 'the largest number of PHP', '9223372036854775807'],
  ['larger', 'more than PHP can hold', '99999999999999999999'],
];

export const aliveIp: CaseFile = {
  name: 'alive-ip',
  cases: () => [
    ...wrongRequests({ name: 'request', path, entry: { user_id: 2, ip: '192.0.2.60' } }),
    ...addresses.map(([name, about, ip, shows = []]) => ({
      name: `address-${name}`,
      about: `the address is ${about}`,
      shows: ['route-alive-ip', ...shows],
      request: send([{ user_id: 2, ip }]),
    })),
    ...users.map(([name, about, value, show]) => ({
      name: `customer-${name}`,
      about: `user_id is ${about}`,
      shows: show === undefined ? [] : [show],
      request: report(path, 'node_id=5', Buffer.from(`{"data":[{"user_id":${value},"ip":"192.0.2.60"}]}`)),
    })),
    { name: 'no-customer', about: 'no user_id', shows: ['body-other-shape'], request: send([{ ip: '192.0.2.60' }]) },
    { name: 'no-address', about: 'no address', shows: ['body-other-shape'], request: send([{ user_id: 2 }]) },
    {
      name: 'known',
      about: 'an address that is there already: only the last time changes',
      shows: ['report-updates', 'online-ipv4'],
      request: send([{ user_id: 2, ip: '192.0.2.50' }]),
    },
    {
      name: 'known-other-node',
      about: 'the same address on another node gets a row of its own',
      shows: ['report-inserts'],
      request: send([{ user_id: 2, ip: '192.0.2.50' }], 6),
    },
    {
      name: 'same-twice',
      about: 'the same customer and address twice, in two ways of writing',
      shows: ['body-same-customer-twice'],
      request: send([
        { user_id: 2, ip: '192.0.2.60' },
        { user_id: 2, ip: '::ffff:192.0.2.60' },
      ]),
    },
    {
      name: 'two-addresses',
      about: 'one customer with two addresses, and what is no address between them',
      shows: ['body-same-customer-twice', 'online-ipv4', 'online-ipv6'],
      request: send([
        { user_id: 2, ip: '192.0.2.60' },
        { user_id: 2, ip: 'nothing' },
        { user_id: 2, ip: '2001:db8::60' },
      ]),
    },
    {
      name: 'first',
      about: 'a customer with one device allowed comes back with it after two hours: its row is there, and changes',
      shows: ['report-updates'],
      request: send([{ user_id: 57, ip: '239.1.57.1' }]),
    },
    {
      name: 'a-minute-later',
      about: 'a minute later: the row changes and keeps its first time',
      shows: ['report-updates'],
      follows: true,
      clock: moment + 60,
      request: send([{ user_id: 57, ip: '239.1.57.1' }]),
    },
    {
      name: 'listed',
      about: 'the customer is in the list',
      shows: ['customer-at-ip-limit'],
      follows: true,
      clock: moment + 60,
      request: ask('/users', 'node_id=7'),
    },
    {
      name: 'second-device',
      about: 'a second device comes back: its row is there too, and changes',
      shows: ['report-updates'],
      follows: true,
      clock: moment + 61,
      request: send([{ user_id: 57, ip: '239.2.57.1' }]),
    },
    {
      name: 'not-listed',
      about: 'and the customer is no longer in the list',
      shows: ['customer-over-ip-limit'],
      follows: true,
      clock: moment + 62,
      request: ask('/users', 'node_id=7'),
    },
    {
      name: 'new-first',
      about: 'a customer with one device allowed comes with one that was never seen: it gets a row',
      shows: ['report-inserts'],
      request: send([{ user_id: 57, ip: '239.3.57.1' }]),
    },
    {
      name: 'new-listed',
      about: 'the customer is in the list',
      shows: ['customer-at-ip-limit'],
      follows: true,
      clock: moment + 1,
      request: ask('/users', 'node_id=7'),
    },
    {
      name: 'new-second',
      about: 'a second one that was never seen gets a row too',
      shows: ['report-inserts'],
      follows: true,
      clock: moment + 2,
      request: send([{ user_id: 57, ip: '239.4.57.1' }]),
    },
    {
      name: 'new-not-listed',
      about: 'and the customer is no longer in the list',
      shows: ['customer-over-ip-limit'],
      follows: true,
      clock: moment + 3,
      request: ask('/users', 'node_id=7'),
    },
    {
      name: '500-entries',
      about: '500 entries',
      shows: ['body-500-entries'],
      request: send(
        Array.from({ length: 500 }, (_, index) => ({
          user_id: 301 + (index % 24),
          ip: index % 2 === 0 ? `198.51.100.${index % 256}` : `2001:db8:${index.toString(16)}::1`,
        })),
      ),
    },
  ],
};
