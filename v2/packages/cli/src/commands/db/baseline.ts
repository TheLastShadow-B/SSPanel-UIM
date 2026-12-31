import {
  baselineFiles,
  compareDefinitions,
  createThrowaway,
  definitionsOf,
  inSession,
  readStructure,
  testServer,
  writeBaseline,
} from '@panel/db/tools';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { databaseSettings } from './settings.ts';
import { renewedFolder } from './types.ts';

/** Settings of a session that differ from one connection to the next, or follow the clock. */
const ownToEachSession = new Set(['timestamp', 'pseudo_thread_id', 'rand_seed1', 'rand_seed2', 'last_gtid']);

/**
 * `panel db baseline [<file>]`: the database that PANEL_DB_* name was built by the old migrations. Compares it
 * with the baseline, applied to an empty database of the same server, and with the committed files. The file
 * holds the session settings that the old panel's own connection has; those of ours must be the same.
 */
export async function baseline([sessionFile]: readonly string[]): Promise<number> {
  const old = databaseSettings();
  const structure = await inSession(old, readStructure);
  const files = await inSession(old, (session) => writeBaseline(session, structure));
  // first of all, because the comparison fails when the committed files cannot be applied
  mkdirSync(renewedFolder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(resolve(renewedFolder, name), text);

  const throwaway = await createThrowaway(testServer(), { baseline: true, migrations: [] });
  let ours;
  let written;
  try {
    ours = await inSession(throwaway.options, readStructure);
    written = await inSession(throwaway.options, (session) => writeBaseline(session, structure));
  } finally {
    await throwaway.drop();
  }
  const compared = compareDefinitions(definitionsOf(structure), definitionsOf(ours));
  const differences = [...compared.differences];
  let total = compared.total;
  const item = (same: boolean, difference: string): void => {
    total++;
    if (!same) differences.push(difference);
  };
  item(
    written['data.sql'] === files['data.sql'],
    'the rows that the old migrations insert are not those of the baseline',
  );

  const committed = new Map(Object.entries(baselineFiles()));
  for (const [name, text] of Object.entries(files)) {
    item(committed.get(name) === text, `baseline/${name} is not what would be written now`);
  }

  if (sessionFile !== undefined) {
    const lines = readFileSync(sessionFile, 'utf8').split('\n').filter(Boolean);
    const theirs = new Map(lines.map((line) => [line.split('\t')[0] ?? '', line.slice(line.indexOf('\t') + 1)]));
    const rows = await inSession(old, (session) => session.rows('SHOW SESSION VARIABLES'));
    for (const { Variable_name: name, Value: value } of rows) {
      if (ownToEachSession.has(String(name))) continue;
      const expected = theirs.get(String(name));
      item(
        expected === String(value),
        `the session setting ${String(name)} is "${String(value)}", the old panel has "${expected ?? ''}"`,
      );
    }
  }

  for (const difference of differences.slice(0, 20)) console.log(difference);
  console.log(`${structure.tables.size} tables, ${total} definitions, files and session settings compared`);
  console.log(`RESULT schema pass=${differences.length === 0} score=${total - differences.length}/${total}`);
  return differences.length === 0 ? 0 : 1;
}
