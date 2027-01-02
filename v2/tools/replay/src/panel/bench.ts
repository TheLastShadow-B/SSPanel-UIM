import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import { setClock } from '@panel/api/dev/file-clock.ts';
import {
  createThrowaway,
  inSession,
  loadDataset,
  migrate,
  readMigrations,
  testServer,
  type Dataset,
  type DatabaseOptions,
} from '@panel/db/tools';
import { changedTables, differences, type Change, type State } from '@panel/recorder';
import { apply, quote, undo, type Session } from './apply.ts';
import { PlaceError, splitSettings, type Settings } from './places.ts';

type Row = Readonly<Record<string, string | null>>;

const asText = (row: Readonly<Record<string, string | number | null>>): Row =>
  Object.fromEntries(Object.entries(row).map(([column, value]) => [column, value === null ? null : String(value)]));

async function primaryKeys(session: Session): Promise<ReadonlyMap<string, readonly string[]>> {
  const keys = new Map<string, string[]>();
  for (const { name, col } of await session.rows(`SELECT c.table_name AS name, k.column_name AS col
      FROM information_schema.tables c LEFT JOIN information_schema.key_column_usage k
        ON k.table_schema = c.table_schema AND k.table_name = c.table_name AND k.constraint_name = 'PRIMARY'
      WHERE c.table_schema = DATABASE() ORDER BY c.table_name, k.ordinal_position`)) {
    if (col === null) throw new Error(`the table ${String(name)} has no primary key, so its changes cannot be named`);
    keys.set(String(name), [...(keys.get(String(name)) ?? []), String(col)]);
  }
  return keys;
}

const itemOf = (row: Row): string => row['item'] ?? '';

/**
 * Everything around one running panel that decides what it answers: its database, what it has counted in Redis, and its
 * clock. Several of them can be used at the same time. The database is made the way a real one gets to the new panel:
 * the tables of the old one, its data, and then the migrations.
 */
export class Bench {
  readonly options: DatabaseOptions;
  readonly clockFile: string;
  /** What every key of this panel in Redis begins with. */
  readonly prefix: string;
  readonly #session: Session;
  readonly #redis: Redis;
  readonly #keys: ReadonlyMap<string, readonly string[]>;
  readonly #first: Snapshot;
  #now: Snapshot;
  /** Settings of the table `config` that are not as at the start. */
  #settings: Settings['settings'] = {};
  /** The rows of the table `app_profile`, as text. At the start there is none. */
  #profiles = '[]';

  private constructor(
    { options, session, redis, folder }: { options: DatabaseOptions; session: Session; redis: Redis; folder: string },
    keys: ReadonlyMap<string, readonly string[]>,
    first: Snapshot,
  ) {
    this.options = options;
    this.prefix = redisPrefix(options);
    this.clockFile = join(folder, 'now');
    this.#session = session;
    this.#redis = redis;
    this.#keys = keys;
    this.#first = this.#now = first;
  }

  /** Makes a bench, hands it to `work`, and removes it whatever happens. `extra` are settings to add to `config`. */
  static async with<T>(dataset: Dataset, extra: readonly string[], work: (bench: Bench) => Promise<T>): Promise<T> {
    const { options, drop } = await createThrowaway(testServer(), { baseline: true, migrations: [] });
    const folder = mkdtempSync(join(tmpdir(), 'panel-replay-'));
    const redis = new Redis({ ...redisServer(), keyPrefix: '', maxRetriesPerRequest: 1 });
    try {
      const { untouched } = await loadDataset(options, dataset);
      if (untouched.length > 0) throw new Error(`the dataset does not name the tables ${untouched.join(', ')}`);
      await migrate(options, { files: readMigrations() });
      return await inSession(options, async (session) => {
        for (const item of extra) await session.run("INSERT INTO config (item, value) VALUES (?, 'not set')", [item]);
        // for rows that are put back: the id 0 is an id, and the order of the tables does not matter
        await session.run(
          "SET SESSION sql_mode = CONCAT(@@sql_mode, ',NO_AUTO_VALUE_ON_ZERO'), foreign_key_checks = 0",
        );
        const keys = await primaryKeys(session);
        const bench = new Bench({ options, session, redis, folder }, keys, await readAll(session, keys));
        const result = await work(bench);
        await bench.#finish();
        return result;
      });
    } finally {
      redis.disconnect();
      rmSync(folder, { recursive: true, force: true });
      await drop();
    }
  }

  setClock(seconds: number): void {
    setClock(this.clockFile, new Date(seconds * 1000));
  }

  /** Puts everything back to the start: the rows that changed, the settings, and what was counted. */
  async startOver(): Promise<void> {
    await this.changes();
    for (const change of this.#between(this.#first, this.#now)) await apply(this.#session, undo(change));
    for (const [table, next] of this.#first.next) {
      if (this.#now.next.get(table) === next) continue;
      await this.#session.run(`ALTER TABLE ${quote(table)} AUTO_INCREMENT = ${BigInt(next)}`);
    }
    this.#settings = {};
    this.#profiles = '[]';
    this.#now = this.#first;
    let cursor = '0';
    do {
      const [next, found] = await this.#redis.scan(cursor, 'MATCH', `${this.prefix}*`, 'COUNT', 1000);
      if (found.length > 0) await this.#redis.del(...found);
      cursor = next;
    } while (cursor !== '0');
  }

  /**
   * Gives these settings of `config` their values, and all others the ones they have at the start. null takes the row
   * away, and it comes back with the next value. The same with the profiles of `app_profile`: a format that is not named
   * has no row.
   */
  async setSettings(settings: Settings['settings']): Promise<void> {
    const { config: wanted, profiles } = splitSettings(settings);
    await this.#setProfiles(profiles);
    const usual = new Map([...(this.#first.rows.get('config')?.values() ?? [])].map((row) => [itemOf(row), row]));
    const given = {
      ...Object.fromEntries(Object.keys(this.#settings).map((item) => [item, usual.get(item)?.['value'] ?? ''])),
      ...wanted,
    };
    const now = (item: string): string | null | undefined =>
      Object.hasOwn(this.#settings, item) ? this.#settings[item] : usual.get(item)?.['value'];
    const fresh = Object.entries(given).filter(([item, value]) => now(item) !== value);
    // before anything is changed, so that a row that is away is never forgotten
    const unknown = fresh.find(([item]) => !usual.has(item));
    if (unknown) throw new PlaceError(`the table config has no setting "${unknown[0]}"`);
    for (const [item, value] of fresh) {
      if (value === null) await this.#session.run('DELETE FROM config WHERE item = ?', [item]);
      else if (now(item) === null) {
        const row = { ...usual.get(item), value };
        await apply(this.#session, { table: 'config', key: {}, after: row });
      } else await this.#session.run('UPDATE config SET value = ? WHERE item = ?', [value, item]);
    }
    if (fresh.length > 0) await this.changes();
    this.#settings = wanted;
  }

  async #setProfiles(profiles: ReadonlyMap<string, Readonly<Record<string, string>>>): Promise<void> {
    const wanted = JSON.stringify([...profiles]);
    if (wanted === this.#profiles) return;
    await this.#session.run('DELETE FROM app_profile');
    for (const [format, parts] of profiles) {
      const columns = ['format', ...Object.keys(parts)].map(quote).join(', ');
      const values = [format, ...Object.values(parts)];
      await this.#session.run(
        `INSERT INTO app_profile (${columns}) VALUES (${values.map(() => '?').join(', ')})`,
        values,
      );
    }
    this.#profiles = wanted;
    await this.changes();
  }

  /** What is different since the last time. */
  async changes(): Promise<readonly Change[]> {
    const before = this.#now;
    this.#now = await readAgain(this.#session, this.#keys, before);
    return this.#between(before, this.#now);
  }

  /** Tables that were not read again are the same object in both. */
  #between(before: Snapshot, after: Snapshot): readonly Change[] {
    const read = new Map([...after.rows].filter(([table, rows]) => before.rows.get(table) !== rows));
    return differences(before.rows, read, this.#keys);
  }

  /** What is left behind must be what was there: otherwise a recording could have seen what another one did. */
  async #finish(): Promise<void> {
    await this.startOver();
    const end = await readAll(this.#session, this.#keys);
    const left = changedTables(this.#first, end, differences(this.#first.rows, end.rows, this.#keys));
    if (left.size > 0) {
      throw new Error(
        `the database is not as it was at the start (${[...left].join(', ')}); a panel that still writes after it has answered can do that`,
      );
    }
  }
}

interface Snapshot extends State {
  /** What the server makes out of the content of each table. */
  readonly sums: ReadonlyMap<string, string>;
}

async function readSums(session: Session, tables: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const rows = await session.rows(`CHECKSUM TABLE ${tables.map(quote).join(', ')} EXTENDED`);
  return new Map(rows.map((row, index) => [tables[index] ?? '', String(row['Checksum'])]));
}

async function readRows(session: Session, table: string, key: readonly string[]): Promise<ReadonlyMap<string, Row>> {
  const rows = (await session.rows(`SELECT * FROM ${quote(table)}`)).map(asText);
  return new Map(rows.map((row) => [JSON.stringify(key.map((column) => row[column])), row]));
}

/** The number that the next row of each table will get. A refused insert uses one up without leaving a row. */
async function readNext(session: Session): Promise<ReadonlyMap<string, string>> {
  const rows = await session.rows(
    `SELECT table_name AS name, auto_increment AS next FROM information_schema.tables
      WHERE table_schema = DATABASE() AND auto_increment IS NOT NULL`,
  );
  return new Map(rows.map((row) => [String(row['name']), String(row['next'])]));
}

async function readAll(session: Session, keys: ReadonlyMap<string, readonly string[]>): Promise<Snapshot> {
  const rows = new Map<string, ReadonlyMap<string, Row>>();
  for (const [table, key] of keys) rows.set(table, await readRows(session, table, key));
  return { rows, next: await readNext(session), sums: await readSums(session, [...keys.keys()]) };
}

/**
 * Reads the tables whose checksum is another one than before; reading all of them after each request would take most of
 * the time of a replay. Should two contents ever have the same checksum, the change is not put back either, and the
 * comparison of every row at the end finds it.
 */
async function readAgain(
  session: Session,
  keys: ReadonlyMap<string, readonly string[]>,
  before: Snapshot,
): Promise<Snapshot> {
  const sums = await readSums(session, [...keys.keys()]);
  const rows = new Map(before.rows);
  for (const [table, key] of keys) {
    if (sums.get(table) !== before.sums.get(table)) rows.set(table, await readRows(session, table, key));
  }
  return { rows, next: await readNext(session), sums };
}

const redisPrefix = ({ name }: DatabaseOptions): string => `${process.env['PANEL_REDIS_PREFIX'] ?? ''}replay:${name}:`;

function redisServer(): { host: string; port: number; username?: string; password?: string } {
  const [host = '127.0.0.1', port = '6379', username, password] = ['HOST', 'PORT', 'USER', 'PASSWORD'].map((key) => {
    const value = process.env[`PANEL_REDIS_${key}`];
    return value === '' ? undefined : value;
  });
  return {
    host,
    port: Number(port),
    ...(password !== undefined && { password, ...(username !== undefined && { username }) }),
  };
}

/** The part of the panel's configuration that leads it to this bench. */
export function environmentOf({ options, prefix }: Bench): Readonly<Record<string, string>> {
  if (!('host' in options.server)) throw new Error('the database server has no host');
  const { host, port, username = '', password = '' } = redisServer();
  return {
    PANEL_DB_HOST: options.server.host,
    PANEL_DB_PORT: String(options.server.port),
    PANEL_DB_NAME: options.name,
    PANEL_DB_USER: options.user,
    PANEL_DB_PASSWORD: options.password,
    PANEL_REDIS_HOST: host,
    PANEL_REDIS_PORT: String(port),
    PANEL_REDIS_USER: username,
    PANEL_REDIS_PASSWORD: password,
    PANEL_REDIS_PREFIX: prefix,
  };
}
