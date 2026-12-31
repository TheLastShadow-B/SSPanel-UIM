import { ownTable } from '../structure/structure.ts';
import type { MigrationFile } from './files.ts';
import type { Statement, Token } from './statements.ts';

/** Reads a statement's tokens from left to right. */
class Reader {
  readonly #tokens: readonly Token[];
  #at = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  /** Goes past these words if they are next. */
  take(...words: readonly string[]): boolean {
    const next = this.#tokens.slice(this.#at, this.#at + words.length);
    if (next.length < words.length || next.some(({ kind, value }, i) => kind !== 'word' || value !== words[i]))
      return false;
    this.#at += words.length;
    return true;
  }

  /** The name that is next. */
  name(): string {
    const token = this.#tokens[this.#at++];
    if (token?.kind !== 'name' && token?.kind !== 'word') throw new Fault('has no name where one is expected');
    if (this.#tokens[this.#at]?.value === '.')
      throw new Fault('names a database; a migration works on the one it is run on');
    return token.raw;
  }

  get rest(): readonly Token[] {
    return this.#tokens.slice(this.#at);
  }

  /** Whether one of these words follows, at any depth or only outside of parentheses. */
  has(words: readonly string[], where: 'anywhere' | 'outside' = 'anywhere'): boolean {
    return this.rest.some(
      ({ kind, value, depth }) => kind === 'word' && words.includes(value) && (where === 'anywhere' || depth === 0),
    );
  }
}

class Fault extends Error {}

/** What the check knows about the tables while it reads the migrations in their order. */
interface Tables {
  /** The old panel's tables. It goes on using them, so nothing may get in its way there. */
  readonly old: ReadonlySet<string>;
  readonly added: Set<string>;
}

const needsIfNotExists = 'must say IF NOT EXISTS, so that it can run again after a run that was stopped';

function createTable(reader: Reader, { old, added }: Tables): void {
  if (!reader.take('IF', 'NOT', 'EXISTS')) throw new Fault(needsIfNotExists);
  const table = reader.name();
  if (old.has(table.toLowerCase()) || added.has(table))
    throw new Fault(`creates the table ${table}, which exists already`);
  if (reader.rest[0]?.value !== '(') throw new Fault('must list the columns of the new table');
  if (reader.has(['SELECT', 'AS'], 'outside')) throw new Fault('must not fill the new table; use INSERT for that');
  const { rest } = reader;
  rest.forEach(({ kind, value }, i) => {
    const target = rest[i + 1]?.raw ?? '';
    if (kind === 'word' && value === 'REFERENCES' && !added.has(target) && target !== table) {
      throw new Fault(`has a foreign key to ${target}, which would keep the old panel from deleting its rows`);
    }
  });
  added.add(table);
}

function addIndex(table: string, unique: boolean, { added }: Tables): void {
  if (unique && !added.has(table)) {
    throw new Fault(`adds a unique key to ${table}, which would refuse rows that the old panel writes`);
  }
}

function createIndex(reader: Reader, unique: boolean, tables: Tables): void {
  if (!reader.take('IF', 'NOT', 'EXISTS')) throw new Fault(needsIfNotExists);
  reader.name();
  if (!reader.take('ON')) throw new Fault('must name its table right after the name of the index');
  addIndex(reader.name(), unique, tables);
}

/** What a new column must not bring along, because it is more than a value that can be left out. */
const moreThanAColumn = [
  'UNIQUE',
  'PRIMARY',
  'KEY',
  'AUTO_INCREMENT',
  'SERIAL',
  'REFERENCES',
  'CHECK',
  'GENERATED',
  'AS',
];

const notColumns = [
  'CONSTRAINT',
  'FOREIGN',
  'CHECK',
  'PRIMARY',
  'PARTITION',
  'PERIOD',
  'SYSTEM',
  'FULLTEXT',
  'SPATIAL',
];

function alterTable(reader: Reader, tables: Tables): void {
  const table = reader.name();
  if (!reader.take('ADD')) throw new Fault('changes a table in another way than by adding to it');
  if (reader.rest.some(({ value, depth }) => value === ',' && depth === 0)) {
    throw new Fault('adds several things; use one statement for each, so that a run can go on where one was stopped');
  }
  const unique = reader.take('UNIQUE');
  if (reader.take('INDEX') || reader.take('KEY') || unique) {
    if (unique && !reader.take('INDEX')) reader.take('KEY');
    if (!reader.take('IF', 'NOT', 'EXISTS')) throw new Fault(needsIfNotExists);
    addIndex(table, unique, tables);
    return;
  }
  const next = reader.rest[0];
  if (!reader.take('COLUMN') && next?.kind === 'word' && notColumns.includes(next.value)) {
    throw new Fault('adds something other than a column or an index');
  }
  if (!reader.take('IF', 'NOT', 'EXISTS')) throw new Fault(needsIfNotExists);
  const column = reader.name();
  if (reader.has(moreThanAColumn)) throw new Fault(`adds the column ${column} with more than a type and a default`);
  const { rest } = reader;
  const notNull = rest.some(
    ({ kind, value }, i) => kind === 'word' && value === 'NOT' && rest[i + 1]?.value === 'NULL',
  );
  if (notNull && !reader.has(['DEFAULT'], 'outside')) {
    throw new Fault(`adds the column ${column}, which must be able to be null or have a default`);
  }
  if (rest.some(({ kind, value }, i) => kind === 'word' && value === 'ON' && rest[i + 1]?.value === 'UPDATE')) {
    throw new Fault(`adds the column ${column} with a value that changes by itself`);
  }
}

function insert(reader: Reader): void {
  reader.take('IGNORE');
  if (!reader.take('INTO')) throw new Fault('must say INSERT INTO');
  reader.name();
  const { rest } = reader;
  if (rest.some(({ kind, value }, i) => kind === 'word' && value === 'DUPLICATE' && rest[i + 1]?.value === 'KEY')) {
    throw new Fault('changes rows that exist already');
  }
}

/** Whether the statement changes rows, so that it can share a transaction with the note about it. */
export const changesRows = ({ tokens }: Statement): boolean => tokens[0]?.value === 'INSERT';

function look(statement: Statement, tables: Tables): void {
  const reader = new Reader(statement.tokens);
  if (statement.tokens.some(({ raw }) => raw.toLowerCase() === ownTable)) {
    throw new Fault(`touches ${ownTable}, which belongs to the program that runs the migrations`);
  }
  if (reader.take('CREATE', 'TABLE')) createTable(reader, tables);
  else if (reader.take('CREATE', 'INDEX')) createIndex(reader, false, tables);
  else if (reader.take('CREATE', 'UNIQUE', 'INDEX')) createIndex(reader, true, tables);
  else if (reader.take('ALTER', 'TABLE')) alterTable(reader, tables);
  else if (reader.take('INSERT')) insert(reader);
  else throw new Fault('does more than add; there are CREATE TABLE, CREATE INDEX, ALTER TABLE ... ADD and INSERT INTO');
}

/**
 * Makes sure that the migrations only add: the old panel must still be able to work with the database.
 * It knows what is allowed, not what is forbidden, so a statement that it does not understand is refused.
 */
export function faultsOf(files: readonly MigrationFile[], oldTables: ReadonlySet<string>): string[] {
  const tables: Tables = { old: oldTables, added: new Set() };
  return files.flatMap(({ name, statements }) =>
    statements.flatMap((statement) => {
      try {
        look(statement, tables);
        return [];
      } catch (error) {
        if (!(error instanceof Fault)) throw error;
        return [`${name}:${statement.line} ${error.message}`];
      }
    }),
  );
}
