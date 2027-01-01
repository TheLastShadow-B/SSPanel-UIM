import type { Change } from '@panel/recorder';
import type { Seen } from './memory.ts';

/** An answer on its way to the connection. */
export interface Reply {
  readonly status: number;
  readonly headers: readonly { readonly name: string; readonly value: string }[];
  readonly body: Buffer;
}

/** One thing that the test server does wrong. */
export interface Fault {
  /** The recording at which it goes wrong. */
  readonly breaks: string;
  /** The recording at which the replay has to notice it, when that is another one. */
  readonly noticed?: string;
  /** What the replay has to say first about it. */
  readonly says: string;
  readonly reply?: (reply: Reply) => Reply;
  readonly changes?: (changes: readonly Change[]) => readonly Change[];
  readonly seen?: (seen: Seen) => Seen;
  readonly count?: (count: number) => number;
}

const users = 'mod_mu-read/users/node-3';
const oneRow = 'mod_mu-write/detect-log/one';

const withColumn = (change: Change, column: string, text: (old: string) => string): Change => ({
  ...change,
  after: { ...change.after, [column]: text(change.after?.[column] ?? '') },
});

/** By name. Each one has to be noticed, at the right recording and in the right place. */
export const faults: Readonly<Record<string, Fault>> = {
  'body-byte': {
    breaks: users,
    says: 'body at data[2].node_speedlimit (byte 250)',
    reply: (reply) => ({
      ...reply,
      body: Buffer.from(reply.body.toString().replace('"node_speedlimit":100', '"node_speedlimit":101')),
    }),
  },
  'header-missing': {
    breaks: users,
    says: 'header ETag: missing; the old panel sent "W/"cc448c45ce2edd7c""',
    reply: (reply) => ({ ...reply, headers: reply.headers.filter(({ name }) => name !== 'ETag') }),
  },
  'header-added': {
    breaks: users,
    says: 'header X-Request-Id: the old panel did not send it; the new one says "1"',
    reply: (reply) => ({ ...reply, headers: [...reply.headers, { name: 'X-Request-Id', value: '1' }] }),
  },
  'header-capitals': {
    breaks: users,
    says: 'header ETag: the new panel spells it etag',
    reply: (reply) => ({
      ...reply,
      headers: reply.headers.map((header) => (header.name === 'ETag' ? { ...header, name: 'etag' } : header)),
    }),
  },
  status: {
    breaks: users,
    says: 'status: the old panel 200, the new one 201',
    reply: (reply) => ({ ...reply, status: 201 }),
  },
  '304-with-body': {
    breaks: 'mod_mu-read/etag/node-info-same',
    says: 'body (byte 1; 0 bytes, and now 2)',
    reply: (reply) => ({ ...reply, body: Buffer.from('{}') }),
  },
  'number-for-text': {
    breaks: 'mod_mu-write/probe-report/node-3',
    says: 'row tcp_probe_round id=3, column config_hash',
    changes: (changes) =>
      changes.map((change) => withColumn(change, 'config_hash', (old) => String(Number.parseFloat(old)))),
  },
  'row-added': {
    breaks: oneRow,
    says: 'row detect_log id=5: the new panel added it, the old one did not',
    changes: (changes) => [
      ...changes,
      ...changes.map((change) => ({ ...withColumn(change, 'id', () => '5'), key: { id: '5' } })),
    ],
  },
  'row-missing': {
    breaks: oneRow,
    says: 'row detect_log id=4: the old panel added it, the new one did not',
    changes: () => [],
  },
  'other-table': {
    breaks: users,
    says: 'row gift_card id=1: the new panel changed it, the old one did not',
    changes: (changes) => [
      ...changes,
      { table: 'gift_card', key: { id: '1' }, before: { status: '0' }, after: { status: '1' } },
    ],
  },
  'new-table': {
    breaks: users,
    says: 'row node_report node_id=1 kind=traffic: the new panel added it, the old one did not',
    changes: (changes) => [
      ...changes,
      {
        table: 'node_report',
        key: { node_id: '1', kind: 'traffic' },
        after: { node_id: '1', kind: 'traffic', body_hash: '', arrived_at: '0' },
      },
    ],
  },
  'wrong-zone': {
    breaks: 'mod_mu-write/dynamic-rate/utc-curve-14',
    says: 'row user id=2, column u',
    seen: (seen) => ({ ...seen, zone: 'Asia/Shanghai' }),
  },
  'limit-one-less': {
    breaks: 'mod_mu-read/access/limit-reached',
    noticed: 'mod_mu-read/access/limit-passed',
    says: 'status: the old panel 401, the new one 200',
    count: (count) => count - 1,
  },
};
