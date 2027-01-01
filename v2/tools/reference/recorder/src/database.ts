import { loadDataset, type Dataset, type DatabaseOptions, type inSession } from '@panel/db/tools';
import type { Change } from './recording.ts';

type Session = Parameters<Parameters<typeof inSession>[1]>[0];
type Row = Readonly<Record<string, string | null>>;

/** Every row of every table, by table and by primary key. */
export type Rows = ReadonlyMap<string, ReadonlyMap<string, Row>>;

export interface State {
  readonly rows: Rows;
  /** The number that the next new row of a table gets. A refused insert uses one up without leaving a row. */
  readonly next: ReadonlyMap<string, string>;
}

const quote = (name: string): string => `\`${name.replaceAll('`', '``')}\``;
const asText = (row: Readonly<Record<string, string | number | null>>): Row =>
  Object.fromEntries(Object.entries(row).map(([column, value]) => [column, value === null ? null : String(value)]));

/** Sorts numbers as numbers, and everything else as text. */
function byKey(a: string, b: string): number {
  const [left, right] = [a, b].map((text) => (/^\["\d+"\]$/.test(text) ? BigInt(text.slice(2, -2)) : undefined));
  if (left !== undefined && right !== undefined) return left < right ? -1 : left > right ? 1 : 0;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** What is different between two states, always in the same order. */
export function differences(
  before: Rows,
  after: Rows,
  keys: ReadonlyMap<string, readonly string[]>,
): readonly Change[] {
  const changes: Change[] = [];
  for (const table of [...after.keys()].sort()) {
    const [old, now] = [before.get(table) ?? new Map<string, Row>(), after.get(table) ?? new Map<string, Row>()];
    if (old === now) continue;
    for (const id of [...new Set([...old.keys(), ...now.keys()])].sort(byKey)) {
      const [was, is] = [old.get(id), now.get(id)];
      const key = Object.fromEntries((keys.get(table) ?? []).map((column) => [column, (is ?? was)?.[column] ?? '']));
      if (was === undefined || is === undefined) {
        changes.push({ table, key, ...(was && { before: was }), ...(is && { after: is }) });
        continue;
      }
      const columns = Object.keys(is).filter((column) => is[column] !== was[column]);
      if (columns.length === 0) continue;
      const only = (row: Row): Row => Object.fromEntries(columns.map((column) => [column, row[column] ?? null]));
      changes.push({ table, key, before: only(was), after: only(is) });
    }
  }
  return changes;
}

/** The tables in which anything is different, the next number included. */
export function changedTables(before: State, after: State, changes: readonly Change[]): ReadonlySet<string> {
  const moved = [...after.next].filter(([table, next]) => before.next.get(table) !== next).map(([table]) => table);
  return new Set([...changes.map(({ table }) => table), ...moved]);
}

/** The database of the reference panel, which starts every recording as the dataset says. */
export class PanelDatabase {
  readonly #session: Session;
  readonly #options: DatabaseOptions;
  readonly #dataset: Dataset;
  readonly keys: ReadonlyMap<string, readonly string[]>;
  /** What was read last, with the checksum that the table had then. */
  readonly #read = new Map<string, { readonly checksum: string; readonly rows: ReadonlyMap<string, Row> }>();

  private constructor(
    session: Session,
    options: DatabaseOptions,
    dataset: Dataset,
    keys: ReadonlyMap<string, readonly string[]>,
  ) {
    this.#session = session;
    this.#options = options;
    this.#dataset = dataset;
    this.keys = keys;
  }

  static async open(session: Session, options: DatabaseOptions, dataset: Dataset): Promise<PanelDatabase> {
    await PanelDatabase.#compareSettings(session, dataset);
    const { untouched } = await loadDataset(options, dataset);
    if (untouched.length > 0) throw new Error(`the dataset does not name the tables ${untouched.join(', ')}`);
    const keys = new Map<string, string[]>();
    for (const row of await session.rows(`SELECT c.table_name AS name, k.column_name AS col
        FROM information_schema.tables c LEFT JOIN information_schema.key_column_usage k
          ON k.table_schema = c.table_schema AND k.table_name = c.table_name AND k.constraint_name = 'PRIMARY'
        WHERE c.table_schema = DATABASE() ORDER BY c.table_name, k.ordinal_position`)) {
      const table = String(row['name']);
      if (row['col'] === null) throw new Error(`the table ${table} has no primary key, so its changes cannot be named`);
      keys.set(table, [...(keys.get(table) ?? []), String(row['col'])]);
    }
    return new PanelDatabase(session, options, dataset, keys);
  }

  /** The dataset has to have the same settings as a new panel: the old panel reads a missing one as nothing. */
  static async #compareSettings(session: Session, dataset: Dataset): Promise<void> {
    const table = dataset.tables.find((one) => one.table === 'config');
    const at = table?.columns.indexOf('item') ?? -1;
    const ours = (table?.rows ?? []).map((row) => row[at] ?? '');
    const theirs = (await session.rows('SELECT item FROM config ORDER BY id')).map((row) => String(row['item']));
    if (JSON.stringify(ours) !== JSON.stringify(theirs)) {
      throw new Error('the dataset does not have the settings of a new panel, in the same order');
    }
  }

  /** Reads a table again only if MariaDB computes another checksum for its rows than the last time. */
  async state(): Promise<State> {
    const all = new Map<string, ReadonlyMap<string, Row>>();
    const tables = [...this.keys.keys()];
    const sums = new Map<string, string>();
    for (const row of await this.#session.rows(`CHECKSUM TABLE ${tables.map(quote).join(', ')}`)) {
      sums.set(String(row['Table']).replace(/^.*\./, ''), String(row['Checksum']));
    }
    for (const [table, keys] of this.keys) {
      const checksum = sums.get(table);
      if (checksum === undefined || checksum === 'null') throw new Error(`the table ${table} has no checksum`);
      const known = this.#read.get(table);
      if (known?.checksum === checksum) {
        all.set(table, known.rows);
        continue;
      }
      const found = (await this.#session.rows(`SELECT * FROM ${quote(table)}`)).map(asText);
      const rows = new Map(found.map((row) => [JSON.stringify(keys.map((column) => row[column])), row]));
      this.#read.set(table, { checksum, rows });
      all.set(table, rows);
    }
    const next = await this.#session.rows(
      'SELECT table_name AS name, auto_increment AS next FROM information_schema.tables WHERE table_schema = DATABASE()',
    );
    return { rows: all, next: new Map(next.map((row) => [String(row['name']), String(row['next'])])) };
  }

  /** Puts these tables back to what the dataset says, their next number included. */
  async restore(tables: ReadonlySet<string>): Promise<void> {
    if (tables.size === 0) return;
    await loadDataset(this.#options, { tables: this.#dataset.tables.filter(({ table }) => tables.has(table)) });
  }

  /** null takes the row away. `restore` brings it back, like everything else in the table. */
  async setSetting(item: string, value: string | null): Promise<void> {
    const { affected } =
      value === null
        ? await this.#session.run('DELETE FROM config WHERE item = ?', [item])
        : await this.#session.run('UPDATE config SET value = ? WHERE item = ?', [value, item]);
    if (affected !== 1) throw new Error(`the setting ${item} is not there, or has this value already`);
  }

  /** For connections that are opened from now on; the old panel opens one for each request. */
  async setZone(offset: number): Promise<void> {
    await this.#session.run(`SET GLOBAL time_zone = '+${String(offset).padStart(2, '0')}:00'`);
  }

  /** What time it is for the database. */
  async now(): Promise<string> {
    return String(await this.#session.value('SELECT UNIX_TIMESTAMP(SYSDATE())'));
  }
}
