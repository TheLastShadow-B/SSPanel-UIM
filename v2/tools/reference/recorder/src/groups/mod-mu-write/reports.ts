import { report, type Case, type Json } from '../../case.ts';
import { access } from '../access.ts';
import { oddNodeIds } from '../nodes.ts';
import { routing } from '../routing.ts';

/** One of the three routes that take a list: `{"data":[…]}`. */
export interface ListRoute {
  /** Stands in front of the names of the cases. */
  readonly name: string;
  readonly path: string;
  /** An entry that the old panel takes. */
  readonly entry: Json;
}

/** Bodies in every wrong form. They are the same for each of the routes, because each reads its body in the same way. */
const bodies: readonly (readonly [name: string, about: string, body: string | Buffer, shows: readonly string[]])[] = [
  ['body-empty', 'no body', '', ['body-empty']],
  ['body-not-json', 'no JSON', 'data=1&more=2', ['body-not-json']],
  ['body-cut', 'JSON that ends too early', '{"data":[', ['body-not-json']],
  ['body-comma', 'JSON with a comma too many', '{"data":[],}', ['body-not-json']],
  ['body-mark', 'JSON after a byte order mark', '\uFEFF{"data":[]}', ['body-not-json']],
  ['body-bytes', 'bytes that are no UTF-8', Buffer.from('7b2264617461223a5b22ff225d7d', 'hex'), ['body-not-json']],
  ['body-null', 'the JSON null', 'null', ['body-other-shape']],
  ['body-false', 'the JSON false', 'false', ['body-other-shape']],
  ['body-0', 'the number 0', '0', ['body-other-shape']],
  ['body-number', 'a number', '5', ['body-other-shape']],
  ['body-text', 'a text', '"data"', ['body-other-shape']],
  ['body-list', 'a list', '[{"data":[]}]', ['body-other-shape']],
  ['body-list-empty', 'an empty list', '[]', ['body-other-shape']],
  ['body-map-empty', 'an empty map', '{}', ['body-other-shape']],
  ['body-other-key', 'another key', '{"Data":[]}', ['body-other-shape']],
  ['data-null', 'data is null', '{"data":null}', ['body-other-shape']],
  ['data-text', 'data is a text', '{"data":"[]"}', ['body-other-shape']],
  ['data-map', 'data is a map', '{"data":{"0":{"user_id":2}}}', ['body-other-shape']],
  ['data-empty', 'data is an empty list', '{"data":[]}', ['body-empty-list']],
  [
    'data-twice',
    'data is there twice, and the last one counts',
    '{"data":[{"user_id":2}],"data":[]}',
    ['body-empty-list'],
  ],
  ['entry-null', 'an entry is null', '{"data":[null]}', ['body-other-shape']],
  ['entry-number', 'an entry is a number', '{"data":[5]}', ['body-other-shape']],
  ['entry-text', 'an entry is a text', '{"data":["5"]}', ['body-other-shape']],
  ['entry-list', 'an entry is a list', '{"data":[[]]}', ['body-other-shape']],
  ['entry-map-empty', 'an entry is an empty map', '{"data":[{}]}', ['body-other-shape']],
];

/** What every one of these routes answers when something about the request itself is wrong. */
export function wrongRequests({ name, path, entry }: ListRoute): readonly Case[] {
  const body = { data: [entry] };
  const named = (part: string): string => `${name}-${part}`;
  return [
    ...access({ method: 'POST', path, query: 'node_id=7', body }, named),
    ...routing({ name, path, query: 'node_id=7', methods: ['POST'] }),
    ...oddNodeIds.map(([part, query, about, show]) => ({
      name: named(part),
      about,
      shows: show === undefined ? [] : [show],
      request: report(path, query, body),
    })),
    ...bodies.map(([part, about, text, shows]) => ({
      name: named(part),
      about,
      shows,
      request: report(path, 'node_id=7', typeof text === 'string' ? Buffer.from(text) : text),
    })),
    {
      name: named('wrong-body-and-node'),
      about: 'the body and the node are both wrong: the body is looked at first',
      request: report(path, 'node_id=999', Buffer.from('{}')),
    },
    {
      name: named('other-content-type'),
      about: 'the header says that the body is a form, and nobody asks it',
      request: {
        ...report(path, 'node_id=7', body),
        headers: [
          ...report(path, '', body).headers.filter((header) => header.name !== 'Content-Type'),
          { name: 'Content-Type', value: 'application/x-www-form-urlencoded' },
        ],
      },
    },
  ];
}
