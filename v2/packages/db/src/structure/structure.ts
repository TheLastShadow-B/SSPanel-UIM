import { quoteName, type Session } from '../connection/session.ts';

/** The table in which the new panel notes its migrations. It is no part of the structure that is compared. */
export const ownTable = 'panel_migration';

/** A database's structure: the statement that creates each table, as the server words it, and whatever else there is. */
export interface Structure {
  readonly tables: ReadonlyMap<string, string>;
  /** Views, triggers, routines and events, each with what defines it. */
  readonly others: ReadonlyMap<string, string>;
}

const others: Readonly<Record<string, string>> = {
  view: 'SELECT table_name AS name, view_definition AS text FROM information_schema.views WHERE table_schema = DATABASE()',
  trigger:
    'SELECT trigger_name AS name, CONCAT_WS(" ", action_timing, event_manipulation, event_object_table, action_statement) AS text ' +
    'FROM information_schema.triggers WHERE trigger_schema = DATABASE()',
  routine:
    'SELECT CONCAT(routine_type, " ", routine_name) AS name, routine_definition AS text ' +
    'FROM information_schema.routines WHERE routine_schema = DATABASE()',
  event:
    'SELECT event_name AS name, event_definition AS text FROM information_schema.events WHERE event_schema = DATABASE()',
};

/** The names of the tables, sorted, without the one in which the migrations are noted. */
export async function tableNames(session: Session): Promise<string[]> {
  const rows = await session.rows(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'",
  );
  return rows
    .map(({ name }) => String(name))
    .filter((name) => name !== ownTable)
    .sort();
}

export async function readStructure(session: Session): Promise<Structure> {
  const tables = new Map<string, string>();
  for (const name of await tableNames(session)) {
    const [row] = await session.rows(`SHOW CREATE TABLE ${quoteName(name)}`);
    // the next number is content, not structure
    tables.set(name, String(row?.['Create Table']).replace(/ AUTO_INCREMENT=\d+(?=[^\n]*$)/, ''));
  }
  const found = new Map<string, string>();
  for (const [kind, sql] of Object.entries(others)) {
    for (const { name, text } of await session.rows(sql)) found.set(`${kind} ${String(name)}`, String(text));
  }
  return { tables, others: found };
}

/** Definitions by name, such as "user: `email`" for a column and "user: UNIQUE KEY `email`" for a key. */
export type Definitions = ReadonlyMap<string, string>;

/**
 * Takes the structure apart, one entry for each column, key, constraint and set of table options, and one for
 * the order of the columns and keys of a table. So a comparison can say what exactly is different.
 */
export function definitionsOf({ tables, others }: Structure): Definitions {
  const found = new Map<string, string>();
  for (const [table, statement] of tables) {
    const lines = statement.split('\n').map((line) => line.trim().replace(/,$/, ''));
    const labels = lines.slice(1, -1).map((line) => {
      const label = /^PRIMARY KEY|^[A-Z ]*`(?:[^`]|``)*`/.exec(line)?.[0] ?? line;
      found.set(`${table}: ${label}`, line);
      return label;
    });
    found.set(`${table}: order`, labels.join(', '));
    found.set(`${table}: options`, (lines.at(-1) ?? '').replace(/^\) /, ''));
  }
  for (const [name, text] of others) found.set(name, text);
  return found;
}

/** One line for each definition, for a file. */
export const writeDefinitions = (definitions: Definitions): string =>
  [...definitions].map(([name, text]) => `${name}\t${text.replaceAll('\n', ' ')}\n`).join('');

export const readDefinitions = (text: string): Definitions =>
  new Map(
    text
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const at = line.indexOf('\t');
        return [line.slice(0, at), line.slice(at + 1)];
      }),
  );

export interface Comparison {
  readonly total: number;
  readonly differences: readonly string[];
}

/** Compares two sets of definitions one by one. */
export function compareDefinitions(expected: Definitions, found: Definitions): Comparison {
  const names = new Set([...expected.keys(), ...found.keys()]);
  const differences: string[] = [];
  for (const name of names) {
    const [want, have] = [expected.get(name), found.get(name)];
    if (want === have) continue;
    if (have === undefined) differences.push(`${name} is missing`);
    else if (want === undefined) differences.push(`${name} should not be there: ${have}`);
    else differences.push(`${name} is "${have}", expected "${want}"`);
  }
  return { total: names.size, differences };
}
