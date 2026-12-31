import type { Row, Session } from '../connection/session.ts';
import { ownTable } from '../structure/structure.ts';

const typeOf: Readonly<Record<string, string>> = {
  tinyint: 'number',
  smallint: 'number',
  mediumint: 'number',
  int: 'number',
  bigint: 'Int64',
  decimal: 'Decimal',
  date: 'DateText',
  datetime: 'DateTimeText',
  timestamp: 'DateTimeText',
  time: 'string',
  char: 'string',
  varchar: 'string',
  tinytext: 'string',
  text: 'string',
  mediumtext: 'string',
  longtext: 'string',
  uuid: 'string',
  inet4: 'string',
  inet6: 'string',
};

const camel = (name: string): string => name.replace(/(?:^|_)([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

/** The type of a column, for the query builder. One that it does not know is an error, not a guess. */
function columnType(column: Row): string {
  const [kind, full] = [String(column['kind']), String(column['full'])];
  const plain = kind === 'enum' ? full.slice('enum('.length, -1).split(',').join(' | ') : typeOf[kind];
  if (plain === undefined) throw new Error(`there is no TypeScript type for ${full}; add it to schema/generate.ts`);
  if (column['nullable'] === 'YES') return `Nullable<${plain}>`;
  return column['has_default'] === 1 ? `HasDefault<${plain}>` : plain;
}

export interface Generated {
  readonly text: string;
  readonly tables: number;
  readonly columns: number;
}

/** Writes the TypeScript types of all tables of the session's database. The text is not formatted yet. */
export async function generateTables(session: Session): Promise<Generated> {
  const columns = await session.rows(
    `SELECT table_name AS name, column_name AS col, data_type AS kind, column_type AS full, is_nullable AS nullable,
       column_default IS NOT NULL OR extra LIKE '%auto_increment%' AS has_default, column_comment AS remark
     FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name <> ?
     ORDER BY table_name, ordinal_position`,
    [ownTable],
  );
  const tables = Map.groupBy(columns, ({ name }) => String(name));
  let text = `// Written by \`panel db types\` from the baseline and the migrations. Do not edit.
// To renew it: v2/bin/panel db types && cp v2/.out/database/tables.ts v2/packages/db/src/schema/tables.ts
import type { DateText, DateTimeText, Decimal, HasDefault, Int64, Nullable } from './column-types.ts';\n`;
  for (const [table, own] of tables) {
    text += `\nexport interface ${camel(table)}Table {\n`;
    for (const column of own) {
      const remark = [String(column['full']), String(column['remark'])]
        .filter(Boolean)
        .join(': ')
        .replaceAll('*/', '* /');
      text += `  /** ${remark} */\n  ${String(column['col'])}: ${columnType(column)};\n`;
    }
    text += '}\n';
  }
  text += '\nexport interface Tables {\n';
  for (const table of tables.keys()) text += `  ${table}: ${camel(table)}Table;\n`;
  text += '}\n';
  return { text, tables: tables.size, columns: columns.length };
}
