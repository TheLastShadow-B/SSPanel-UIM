import { openDatabase, sql, type Database, type DatabaseOptions, type Unit } from '@panel/db';

export interface Watcher {
  /** Told about every statement when it is sent, as its kind and its table: `Select user`. */
  readonly sent?: (what: string, newest: boolean) => void;
  /** Told when the database has answered. The program gets the answer when this is done. */
  readonly answered?: (what: string) => Promise<void> | void;
}

const tableName = /"table":\{"kind":"SchemableIdentifierNode","identifier":\{"kind":"IdentifierNode","name":"([^"]+)"/;

/** JSON has no whole numbers of 64 bits, and only the name of the table is looked for in it. */
const withoutBigints = (_: string, value: unknown): unknown => (typeof value === 'bigint' ? String(value) : value);

/** The same database, with somebody who sees every statement. */
export function watched(database: Database, { sent, answered }: Watcher): Database {
  const plugin = (newest: boolean): Parameters<Unit['withPlugin']>[0] => {
    const running = new WeakMap<object, string>();
    return {
      transformQuery: ({ node, queryId }) => {
        const what = `${node.kind.replace('QueryNode', '')} ${tableName.exec(JSON.stringify(node, withoutBigints))?.[1] ?? '?'}`;
        running.set(queryId, what);
        sent?.(what, newest);
        return node;
      },
      transformResult: async ({ queryId, result }) => {
        await answered?.(running.get(queryId) ?? '?');
        return result;
      },
    };
  };
  return { ...database, unit: (options) => database.unit(options).withPlugin(plugin(options?.newest === true)) };
}

/** What stands still while a table is locked. */
export interface Standstill {
  /** How many statements wait for the table now. */
  readonly waiting: () => Promise<number>;
  /** Lets them go on. */
  readonly end: () => Promise<void>;
}

/** Keeps everybody from a table, as if the database were too slow to answer, until `end` or until the work is done. */
export async function whileLocked(
  options: DatabaseOptions,
  table: 'node' | 'session' | 'tcp_probe_round',
  work: (still: Standstill) => Promise<void>,
): Promise<void> {
  // a lock belongs to its connection, so there is only one
  const own = openDatabase({ ...options, maxConnections: 1 });
  const db = own.unit();
  const end = async (): Promise<void> => {
    await sql`UNLOCK TABLES`.execute(db);
  };
  await sql`LOCK TABLES ${sql.table(table)} WRITE`.execute(db);
  try {
    await work({
      waiting: async () => {
        const waits = sql`SELECT id FROM information_schema.processlist WHERE db = DATABASE() AND state LIKE '%table%lock%'`;
        return (await waits.execute(db)).rows.length;
      },
      end,
    });
  } finally {
    await end();
    await own.close();
  }
}

/** Does something while the row of a setting is missing, as after somebody has deleted it, and puts it back. */
export async function withoutSetting(db: Unit, item: string, work: () => Promise<void>): Promise<void> {
  const row = await db.selectFrom('config').selectAll().where('item', '=', item).executeTakeFirstOrThrow();
  await db.deleteFrom('config').where('item', '=', item).execute();
  try {
    await work();
  } finally {
    await db.insertInto('config').values(row).execute();
  }
}
