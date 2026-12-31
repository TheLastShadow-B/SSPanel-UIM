/** A piece of SQL: a word, a name in backticks, a text or number, or a single sign. */
export interface Token {
  readonly kind: 'word' | 'name' | 'text' | 'number' | 'sign';
  /** The same as `raw`, but words are in capital letters. */
  readonly value: string;
  /** As it was written; for a name, without its backticks. */
  readonly raw: string;
  /** How deep in parentheses it stands. */
  readonly depth: number;
}

export interface Statement {
  /** As it stands in the file, without the semicolon and the comments in front. */
  readonly text: string;
  readonly line: number;
  readonly tokens: readonly Token[];
}

/** The SQL of a migration cannot be read, or does something it must not. */
export class MigrationError extends Error {
  override readonly name = 'MigrationError';
}

const pattern =
  /(?<space>\s+|--(?=\s|$)[^\n]*|#[^\n]*|\/\*(?!M?!)[^]*?\*\/)|(?<text>'(?:[^'\\]|\\[^]|'')*'|"(?:[^"\\]|\\[^]|"")*")|`(?<name>(?:[^`]|``)+)`|(?<number>\d[\w.]*)|(?<word>[\w$\u0080-\uffff]+)|(?<sign>[^])/gy;

/** Takes a file apart into its statements. It knows texts and comments, so a semicolon in one of them does no harm. */
export function splitStatements(sql: string): Statement[] {
  const statements: Statement[] = [];
  let tokens: Token[] = [];
  let start = 0;
  let depth = 0;
  const lineAt = (index: number): number => sql.slice(0, index).split('\n').length;
  const finish = (end: number): void => {
    if (tokens.length === 0) return;
    if (depth !== 0) throw new MigrationError(`line ${lineAt(start)}: the parentheses do not match`);
    statements.push({ text: sql.slice(start, end).trim(), line: lineAt(start), tokens });
    tokens = [];
  };
  for (const { groups = {}, index } of sql.matchAll(pattern)) {
    const { space, text, name, number, word, sign } = groups;
    if (space !== undefined) continue;
    if (sign === ';') {
      finish(index);
      continue;
    }
    if (tokens.length === 0) start = index;
    if (sign === '(') depth++;
    if (sign === ')') depth--;
    if (sign === '`' || sign === "'" || sign === '"')
      throw new MigrationError(`line ${lineAt(index)}: a quote is not closed`);
    // a comment that MariaDB carries out would hide a statement from the check
    if (sign === '/' && sql[index + 1] === '*')
      throw new MigrationError(`line ${lineAt(index)}: a comment that is not one, or is not closed`);
    const add = (kind: Token['kind'], raw: string): void => {
      tokens.push({ kind, value: kind === 'word' ? raw.toUpperCase() : raw, raw, depth });
    };
    if (text !== undefined) add('text', text);
    else if (name !== undefined) add('name', name.replaceAll('``', '`'));
    else if (number !== undefined) add('number', number);
    else if (word !== undefined) add('word', word);
    else add('sign', sign ?? '');
  }
  finish(sql.length);
  return statements;
}
