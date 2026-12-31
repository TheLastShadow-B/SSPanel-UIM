import { baselineTables, baselineVersion } from '../baseline/baseline.ts';
import { DatabaseError } from '../connection/errors.ts';
import type { DatabaseOptions } from '../connection/options.ts';
import { inSession, usualMode, type Session } from '../connection/session.ts';
import { ownTable } from '../structure/structure.ts';
import { checksumOf, type MigrationFile } from './files.ts';
import { changesRows, faultsOf } from './only-adds.ts';
import { MigrationError, type Statement } from './statements.ts';

/*
 * MariaDB makes every CREATE and ALTER final by itself, so a migration cannot be undone as a whole when the
 * run ends in the middle. Instead the runner notes each step, and the next run goes on from there:
 *
 * - `done` counts the statements that have taken effect.
 * - `running` is 1 from just before a statement until its effect is noted. When a run finds a 1, the one
 *   before it was stopped at that point, and nobody knows whether statement `done` + 1 took effect. Every
 *   statement says IF NOT EXISTS, so it is run again; only then may it find that its work exists already.
 * - Rows are inserted in one transaction with the note, so there is no doubt about those.
 */
const createOwnTable = `CREATE TABLE IF NOT EXISTS \`${ownTable}\` (
  \`number\` int unsigned NOT NULL PRIMARY KEY,
  \`name\` varchar(255) NOT NULL,
  \`checksum\` char(64) NOT NULL COMMENT 'SHA-256 of the file',
  \`done\` int unsigned NOT NULL DEFAULT 0 COMMENT 'statements that took effect',
  \`done_checksum\` char(64) NOT NULL COMMENT 'SHA-256 of those statements',
  \`running\` tinyint unsigned NOT NULL DEFAULT 0 COMMENT '1: the next statement may have taken effect',
  \`started_at\` datetime NOT NULL COMMENT 'UTC',
  \`finished_at\` datetime DEFAULT NULL COMMENT 'UTC'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Migrations of the new panel'`;

interface Noted {
  readonly number: number;
  readonly name: string;
  readonly checksum: string;
  readonly done: number;
  readonly doneChecksum: string;
  readonly running: boolean;
  readonly finished: boolean;
}

const checksumOfFirst = (statements: readonly Statement[], count: number): string =>
  checksumOf(
    statements
      .slice(0, count)
      .map(({ text }) => text)
      .join('\0'),
  );

const tableExists = async (session: Session, name: string): Promise<boolean> =>
  (await session.value(
    'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
    [name],
  )) !== '0';

/** The version that the old panel notes in its table `config`, or undefined when this is not its database. */
async function oldVersion(session: Session): Promise<string | undefined> {
  if (!(await tableExists(session, 'config'))) return undefined;
  const value = await session.value("SELECT value FROM config WHERE item = 'db_version'");
  return typeof value === 'string' && /^\d{1,10}$/.test(value) ? value : undefined;
}

/** Why the migrations cannot start on this database, if they cannot. */
function wrongVersion(version: string | undefined): string | undefined {
  if (version === undefined) return 'this is not a database of the old panel: its table `config` has no `db_version`';
  if (version === baselineVersion) return undefined;
  const how =
    Number(version) < Number(baselineVersion)
      ? 'bring it there with the old panel first: php xcat Migration latest'
      : 'the baseline in v2/packages/db/baseline must be renewed first';
  return `the database is at version ${version} of the old panel, and the migrations start from ${baselineVersion}; ${how}`;
}

async function readNotes(session: Session): Promise<Map<number, Noted>> {
  if (!(await tableExists(session, ownTable))) return new Map();
  const rows = await session.rows(`SELECT * FROM \`${ownTable}\` ORDER BY number`);
  return new Map(
    rows.map((row) => [
      Number(row['number']),
      {
        number: Number(row['number']),
        name: String(row['name']),
        checksum: String(row['checksum']),
        done: Number(row['done']),
        doneChecksum: String(row['done_checksum']),
        running: row['running'] === 1,
        finished: row['finished_at'] !== null,
      },
    ]),
  );
}

/** What stands between the files and what the database has noted about them. */
function conflicts(files: readonly MigrationFile[], notes: ReadonlyMap<number, Noted>): string[] {
  const wrong: string[] = [];
  const known = new Map(files.map((file) => [file.number, file]));
  const last = Math.max(0, ...notes.keys());
  for (const note of notes.values()) {
    const file = known.get(note.number);
    if (!file) {
      wrong.push(
        `${note.name} was applied to this database, but there is no such file; is this an older version of the panel?`,
      );
    } else if (note.finished && file.checksum !== note.checksum) {
      wrong.push(
        `${file.name} was applied as ${note.name} and has changed since; undo the change and add a new migration`,
      );
    } else if (!note.finished && note.running && file.checksum !== note.checksum) {
      wrong.push(`${file.name} has changed since a run of it was stopped; undo the change, and run it again`);
    } else if (!note.finished && checksumOfFirst(file.statements, note.done) !== note.doneChecksum) {
      wrong.push(
        `${file.name} has changed in one of its first ${note.done} statements, which have taken effect; undo that`,
      );
    }
  }
  for (const { name, number } of files) {
    if (number < last && !notes.has(number))
      wrong.push(`${name} comes before a migration that was applied already; give it a new number`);
  }
  return wrong;
}

export interface MigrateOptions {
  readonly files: readonly MigrationFile[];
  /** How long to wait for another run on the same database to end. */
  readonly waitSeconds?: number;
  readonly report?: (line: string) => void;
}

/** The server's remarks that say a statement did nothing, because what it adds is there. */
const existsAlready = new Set([1050, 1060, 1061]);

async function apply(session: Session, file: MigrationFile, before: Noted | undefined): Promise<void> {
  const { statements } = file;
  if (before) {
    await session.run(`UPDATE \`${ownTable}\` SET name = ?, checksum = ? WHERE number = ?`, [
      file.name,
      file.checksum,
      file.number,
    ]);
  } else {
    await session.run(
      `INSERT INTO \`${ownTable}\` (number, name, checksum, done_checksum, started_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())`,
      [file.number, file.name, file.checksum, checksumOfFirst(statements, 0)],
    );
  }
  const first = before?.done ?? 0;
  for (const [i, statement] of statements.entries()) {
    if (i < first) continue;
    const note = (): Promise<unknown> =>
      session.run(`UPDATE \`${ownTable}\` SET done = ?, done_checksum = ?, running = 0 WHERE number = ?`, [
        i + 1,
        checksumOfFirst(statements, i + 1),
        file.number,
      ]);
    try {
      if (changesRows(statement)) {
        await session.run('START TRANSACTION');
        await session.run(statement.text);
        await note();
        await session.run('COMMIT');
        continue;
      }
      await session.run(`UPDATE \`${ownTable}\` SET running = 1 WHERE number = ?`, [file.number]);
      const { warnings } = await session.run(statement.text);
      const remarks = warnings > 0 ? await session.rows('SHOW WARNINGS') : [];
      const mayExist = i === first && before?.running === true;
      if (!mayExist && remarks.some(({ Code }) => existsAlready.has(Number(Code)))) {
        throw new MigrationError('what it adds was there already, and no migration had added it');
      }
      await note();
    } catch (error) {
      if (!(error instanceof DatabaseError) && !(error instanceof MigrationError)) throw error;
      // the server refused it, so it had no effect; without an answer the mark stays, because nobody knows
      if (error instanceof MigrationError || error.number !== undefined) {
        await session.run('ROLLBACK');
        await session.run(`UPDATE \`${ownTable}\` SET running = 0 WHERE number = ?`, [file.number]);
      }
      throw new MigrationError(
        `${file.name}:${statement.line} statement ${i + 1} of ${statements.length}: ${error.message}`,
      );
    }
  }
  await session.run(`UPDATE \`${ownTable}\` SET finished_at = UTC_TIMESTAMP() WHERE number = ?`, [file.number]);
}

/**
 * Applies the migrations that the database does not have yet, and returns their names. It refuses to start
 * on a database that is not at the old panel's version of the baseline, and it leaves that version as it is.
 */
export function migrate(
  options: DatabaseOptions,
  { files, waitSeconds = 30, report = () => undefined }: MigrateOptions,
): Promise<string[]> {
  return inSession(options, async (session) => {
    const faults = faultsOf(files, baselineTables());
    if (faults.length > 0) throw new MigrationError(faults.join('\n'));
    await session.run(`SET SESSION sql_mode = '${usualMode}'`);
    // an ALTER that waits for a long transaction makes everyone else wait behind it
    await session.run('SET SESSION lock_wait_timeout = 30');
    // The lock belongs to the connection that does the work. When this program is killed while the server
    // works on a statement, the server keeps both until the statement is done, and so the next run waits.
    const lock = `panel_migrate_${checksumOf(options.name).slice(0, 32)}`;
    if ((await session.value('SELECT GET_LOCK(?, ?)', [lock, waitSeconds])) !== 1) {
      throw new MigrationError(`another run is at work on this database; it was not done after ${waitSeconds} seconds`);
    }
    const wrong = wrongVersion(await oldVersion(session));
    if (wrong !== undefined) throw new MigrationError(wrong);
    await session.run(createOwnTable);
    const notes = await readNotes(session);
    const between = conflicts(files, notes);
    if (between.length > 0) throw new MigrationError(between.join('\n'));
    const applied: string[] = [];
    for (const file of files) {
      const note = notes.get(file.number);
      if (note?.finished) continue;
      await apply(session, file, note);
      report(`${file.name} applied`);
      applied.push(file.name);
    }
    return applied;
  });
}

export interface MigrationStatus {
  readonly oldVersion: string | undefined;
  /** Why `migrate` would refuse, one line for each reason. */
  readonly problems: readonly string[];
  readonly migrations: readonly { readonly name: string; readonly state: 'applied' | 'stopped halfway' | 'waiting' }[];
}

/** Says where a database stands. It changes nothing. */
export function migrationStatus(options: DatabaseOptions, files: readonly MigrationFile[]): Promise<MigrationStatus> {
  return inSession(options, async (session) => {
    const version = await oldVersion(session);
    const notes = await readNotes(session);
    const wrong = wrongVersion(version);
    return {
      oldVersion: version,
      problems: [
        ...(wrong === undefined ? [] : [wrong]),
        ...faultsOf(files, baselineTables()),
        ...conflicts(files, notes),
      ],
      migrations: files.map(({ name, number }) => {
        const note = notes.get(number);
        return { name, state: note === undefined ? 'waiting' : note.finished ? 'applied' : 'stopped halfway' };
      }),
    };
  });
}
