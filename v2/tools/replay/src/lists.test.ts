import { baselineTables } from '@panel/db/tools';
import { expect, test } from 'vitest';
import { readRecordings } from './choose.ts';
import { lessStrict, lessStrictFor } from './less-strict.ts';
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

test('where an entry demands another answer, it says in full which one: the refusal or the file', () => {
  const kinds = [...demanded].map(([name, { answer, changes }]) => {
    const body = answer.body.toString();
    const kind = body.startsWith('{"ret":0,')
      ? 'the refusal'
      : body.startsWith('---\n')
        ? 'the file'
        : 'something else';
    const rows = changes.map(({ table, key }) => `${table} ${key['id'] ?? ''}`).join(', ');
    return `${name}: ${answer.status}, ${kind}, ${rows === '' ? 'no row' : rows}`;
  });
  expect(kinds.sort()).toEqual([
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
