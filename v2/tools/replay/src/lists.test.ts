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
