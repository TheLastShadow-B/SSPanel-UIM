import { moment } from '@panel/dataset';
import { report, type Case, type CaseFile, type Json } from '../../case.ts';
import { wrongRequests } from './reports.ts';

const path = '/users/detectlog';
const send = (data: Json, node = 5): NonNullable<Case['request']> => report(path, `node_id=${node}`, { data });

const values: readonly (readonly [name: string, about: string, value: string, shows?: string])[] = [
  ['text', 'the number as text', '"2"', 'body-numbers-as-text'],
  ['text-more', 'the number and then letters', '"2abc"', 'body-numbers-as-text'],
  ['text-word', 'a word', '"abc"', 'body-numbers-as-text'],
  ['fraction', 'a number with decimals', '2.7', 'body-fractions'],
  ['negative', 'a negative number', '-2', 'body-negative'],
  ['null', 'null', 'null', 'body-other-shape'],
  ['true', 'true', 'true', 'body-other-shape'],
  ['list', 'a list', '[2]', 'body-other-shape'],
  ['map', 'a map', '{"id":2}', 'body-other-shape'],
  ['larger', 'more than PHP can hold', '99999999999999999999'],
];

export const detectLog: CaseFile = {
  name: 'detect-log',
  cases: () => [
    ...wrongRequests({ name: 'request', path, entry: { user_id: 2, list_id: 1 } }),
    {
      name: 'one',
      about: 'a customer broke a rule',
      shows: ['route-detect-log', 'report-inserts'],
      request: send([{ user_id: 2, list_id: 1 }]),
    },
    {
      name: 'again',
      about: 'the same once more a minute later: another row',
      shows: ['report-inserts'],
      follows: true,
      // not in the same second, where the new panel takes it for the first one sent again
      clock: moment + 60,
      request: send([{ user_id: 2, list_id: 1 }]),
    },
    {
      name: 'same-twice',
      about: 'the same twice in one report: two rows',
      shows: ['body-same-customer-twice'],
      request: send([
        { user_id: 2, list_id: 1 },
        { user_id: 2, list_id: 1 },
      ]),
    },
    {
      name: 'unknown-customer',
      about: 'a customer who is not there',
      shows: ['body-unknown-customer'],
      request: send([{ user_id: 999, list_id: 1 }]),
    },
    { name: 'unknown-rule', about: 'a rule that is not there', request: send([{ user_id: 2, list_id: 999 }]) },
    { name: 'no-rule', about: 'no list_id', shows: ['body-other-shape'], request: send([{ user_id: 2 }]) },
    { name: 'no-customer', about: 'no user_id', shows: ['body-other-shape'], request: send([{ list_id: 1 }]) },
    ...values.flatMap(([name, about, value, show]) =>
      (['user_id', 'list_id'] as const).map((column) => {
        const other = column === 'user_id' ? 'list_id' : 'user_id';
        return {
          name: `${column === 'user_id' ? 'customer' : 'rule'}-${name}`,
          about: `${column} is ${about}`,
          shows: show === undefined ? [] : [show],
          request: report(path, 'node_id=5', Buffer.from(`{"data":[{"${column}":${value},"${other}":1}]}`)),
        };
      }),
    ),
    {
      name: '500-entries',
      about: '500 entries',
      shows: ['body-500-entries'],
      request: send(
        Array.from({ length: 500 }, (_, index) => ({ user_id: 301 + (index % 24), list_id: 1 + (index % 7) })),
      ),
    },
  ],
};
