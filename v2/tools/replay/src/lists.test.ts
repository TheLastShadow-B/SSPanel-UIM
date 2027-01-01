import { baselineTables } from '@panel/db/tools';
import { expect, test } from 'vitest';
import { readRecordings } from './choose.ts';
import { lessStrict, lessStrictFor, type Instead } from './less-strict.ts';
import { faultsOfLists } from './lists.ts';
import { onlyNewTables } from './only-new.ts';

const all = readRecordings();

test('every entry of the lists is about a recording', () => {
  expect(faultsOfLists(all)).toEqual([]);
});

test('an entry that no recording needs is a fault', () => {
  const lenient = [
    ...lessStrict,
    { shows: 'ping', answered: 418, status: [400, 499], rows: true, reason: 'none' },
  ] as const;
  expect(faultsOfLists(all, { lenient, must: ['mod_mu-read', 'mod_mu-nothing'] })).toEqual([
    'less-strict.ts: no recording needs the entry for ping, answered 418',
    expect.stringMatching(/^must-pass\.ts: no recording has the name "mod_mu-nothing"/),
  ]);
});

test('an entry with a name is about that recording alone, and a name that is not there is a fault', () => {
  const reason = 'none';
  const entry = {
    shows: 'route-ping',
    answered: 200,
    name: 'ping/ping',
    status: [200, 200],
    rows: true,
    reason,
  } as const;
  const names = all.flatMap(({ steps }) =>
    steps.flatMap(({ name, recording }) => (lessStrictFor(recording, [entry]) === entry ? [name] : [])),
  );
  expect(names).toEqual(['mod_mu-read/ping/ping']);
  const lenient = [...lessStrict, { ...entry, name: 'ping/gone' }];
  expect(faultsOfLists(all, { lenient, must: [] })).toEqual([
    'less-strict.ts: no recording needs the entry for ping/gone, route-ping, answered 200',
  ]);
});

test('no table of the old panel is left out of the comparison', () => {
  const old = baselineTables();
  expect(old).toContain('detect_log');
  expect([...onlyNewTables.keys()].filter((table) => old.has(table))).toEqual([]);
});

/** The statuses besides 405 and 500 that an entry may be about: each of them for its own words, and for no other. */
const alsoAccepted: Readonly<Record<string, number>> = {
  'key-with-markup': 401,
  'sub-token-cleaned': 200,
  'sub-log-agent-cleaned': 200,
  'sub-notify': 500,
  'sub-limit-token': 200,
};

test('only an answer of the kind that the reason speaks of is compared less strictly', () => {
  for (const { name, recording } of all.flatMap(({ steps }) => steps)) {
    const entry = lessStrictFor(recording);
    if (!('answer' in recording)) expect([name, entry]).toEqual([name, undefined]);
    else if (entry) {
      const accepted = [alsoAccepted[entry.shows], 405, 500];
      expect([name, accepted]).toEqual([name, expect.arrayContaining([recording.answer.status])]);
    } else expect([name, recording.answer.status]).not.toEqual([name, 500]);
  }
});

/** What an entry demands instead of what is recorded, by the name of the recording. */
const demanded = new Map(
  all.flatMap(({ steps }) =>
    steps.flatMap(({ name, recording }) => {
      const entry = lessStrictFor(recording);
      return entry && 'instead' in entry && 'answer' in recording ? [[name, entry.instead(recording)] as const] : [];
    }),
  ),
);

test('where an entry demands another answer, it says in full which one: the refusal, the file, or ok', () => {
  const kinds = [...demanded].map(([name, { answer, changes }]) => {
    const body = answer.body.toString();
    const kind = body.startsWith('{"ret":0,')
      ? 'the refusal'
      : body.startsWith('---\n')
        ? 'the file'
        : body === '{"ret":1,"msg":"ok"}'
          ? 'ok'
          : 'something else';
    const rows = changes.map(({ table, key }) => `${table} ${key['id'] ?? ''}`).join(', ');
    return `${name}: ${answer.status}, ${kind}, ${rows === '' ? 'no row' : rows}`;
  });
  expect(kinds.sort()).toEqual([
    'mod_mu-write/traffic/customer-fraction: 200, ok, node 7',
    'mod_mu-write/traffic/customer-list-of-two: 200, ok, node 7',
    'mod_mu-write/traffic/customer-list: 200, ok, node 7',
    'mod_mu-write/traffic/customer-map: 200, ok, node 7',
    'mod_mu-write/traffic/customer-missing: 200, ok, node 7',
    'mod_mu-write/traffic/customer-negative: 200, ok, node 7',
    'mod_mu-write/traffic/customer-text-word: 200, ok, node 7',
    'mod_mu-write/traffic/download-text-empty: 200, ok, no row',
    'mod_mu-write/traffic/download-text-word: 200, ok, no row',
    'mod_mu-write/traffic/log-customer-65: 200, ok, node 7, user 65',
    'mod_mu-write/traffic/log-unknown-customer: 200, ok, node 7',
    'mod_mu-write/traffic/unknown-in-the-middle: 200, ok, node 7, user 2, user 3',
    'mod_mu-write/traffic/upload-huge: 200, ok, no row',
    'mod_mu-write/traffic/upload-list: 200, ok, no row',
    'mod_mu-write/traffic/upload-map: 200, ok, no row',
    'mod_mu-write/traffic/upload-negative-too-much: 200, ok, no row',
    'mod_mu-write/traffic/upload-text-empty: 200, ok, no row',
    'mod_mu-write/traffic/upload-text-word: 200, ok, no row',
    'sub-request/access/token-cleaned-bold: 200, the refusal, no row',
    'sub-request/access/token-cleaned-image: 200, the refusal, no row',
    'sub-request/access/token-cleaned-inside: 200, the refusal, no row',
    'sub-request/access/token-cleaned-nothing: 200, the refusal, no row',
    'sub-request/access/token-cleaned-script: 200, the refusal, no row',
    'sub-request/access/token-cleaned-tag: 200, the refusal, no row',
    'sub-request/access/token-cleaned-word: 200, the refusal, no row',
    'sub-request/limits/token-6: 200, the refusal, no row',
    'sub-request/log/agent-encoded: 200, the file, subscribe_log 1',
    'sub-request/log/agent-link: 200, the file, subscribe_log 1',
    'sub-request/log/agent-script: 200, the file, subscribe_log 1',
    'sub-request/log/agent-tag: 200, the file, subscribe_log 1',
    'sub-request/log/notify-messenger-again: 200, the file, subscribe_log 2',
    'sub-request/log/notify-messenger: 200, the file, email_queue 1, subscribe_log 1',
  ]);
});

/** What the old panel did in a recording of traffic that it took. */
const recorded = (name: string): Instead => {
  const step = all.flatMap(({ steps }) => steps).find((one) => one.name === `mod_mu-write/traffic/${name}`);
  if (!step || !('answer' in step.recording) || step.recording.answer.status !== 200) throw new Error(name);
  const { answer, changes } = step.recording;
  return { answer, changes };
};
const demandedOfTraffic = (name: string): Instead | undefined => demanded.get(`mod_mu-write/traffic/${name}`);

test('a report with an entry for nobody is demanded as the old panel took one without a customer', () => {
  const names = ['text-word', 'fraction', 'negative', 'list', 'list-of-two', 'map', 'missing'];
  for (const name of names) expect(demandedOfTraffic(`customer-${name}`)).toEqual(recorded('customer-zero'));
  expect(demandedOfTraffic('log-unknown-customer')).toEqual(recorded('no-customer'));
});

test('a customer whose day is damaged is demanded to be billed as the old panel billed the one before, without the day', () => {
  const { answer, changes } = recorded('log-customer-64');
  const expected = changes.flatMap((change) =>
    change.table === 'hourly_usage' ? [] : [{ ...change, key: { id: change.key['id'] === '64' ? '65' : '7' } }],
  );
  expect(expected.map(({ table }) => table)).toEqual(['node', 'user']);
  expect(demandedOfTraffic('log-customer-65')).toEqual({ answer, changes: expected });
});

test('the name of a client program is demanded as it was sent, with its markup as text', () => {
  const names = [...demanded].flatMap(([name, { changes }]) =>
    name.includes('/log/agent-') ? changes.map(({ after }) => after?.['request_user_agent']) : [],
  );
  expect(names).toEqual([
    'App/1.0 &lt;script&gt;alert(1)&lt;/script&gt;',
    'App/1.0 &lt;img src=x onerror=alert(1)&gt;',
    '&lt;a href="javascript:alert(1)" onclick="x()"&gt;App&lt;/a&gt;',
    'App %3Cscript%3E &lt;script&gt; &#60;script&#62;',
  ]);
});
